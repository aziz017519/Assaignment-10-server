const env = require("../../config/env");
const service = require("./service");
const { ok, fail } = require("../../utils/responses");

exports.createSession = async (req, res, next) => {
  try {
    const data = await service.createCheckoutSession(req.user, req.body.bookingId);
    return ok(res, data, "Checkout session created", 201);
  } catch (err) {
    return next(err);
  }
};

exports.verifySession = async (req, res, next) => {
  try {
    const data = await service.verifySession(req.user, req.body.sessionId);
    return ok(res, data, data.message || "Payment verified");
  } catch (err) {
    return next(err);
  }
};

/**
 * Stripe webhook — signature verified against STRIPE_WEBHOOK_SECRET.
 * Only after successful verification do we mark the transaction/booking Paid.
 * Mounted with express.raw (see src/app.js).
 */
exports.webhook = async (req, res, next) => {
  try {
    if (!env.STRIPE_WEBHOOK_SECRET) {
      return fail(res, "Webhook secret not configured", 503);
    }
    const stripe = service.getStripe();

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.rawBody || req.body, req.headers["stripe-signature"], env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
      return fail(res, `Webhook signature verification failed: ${err.message}`, 400);
    }

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        await service.markPaid({
          transactionId: session.client_reference_id || session.metadata?.transactionId,
          stripeSessionId: session.id,
          verifiedVia: "webhook",
        });
        break;
      }
      case "checkout.session.expired": {
        const session = event.data.object;
        await service.markFailed({
          transactionId: session.client_reference_id || session.metadata?.transactionId,
          stripeSessionId: session.id,
          reason: "Checkout session expired",
        });
        break;
      }
      case "checkout.session.async_payment_failed":
      case "payment_intent.payment_failed": {
        const obj = event.data.object;
        const sessionId = obj.id?.startsWith("cs_") ? obj.id : obj.latest_charge ? undefined : undefined;
        await service.markFailed({
          stripeSessionId: sessionId || obj.metadata?.stripeSessionId,
          transactionId: obj.metadata?.transactionId || obj.client_reference_id,
          reason: obj.last_payment_error?.message || "Payment failed",
        });
        break;
      }
      case "charge.refunded": {
        const charge = event.data.object;
        const sessionId = charge.metadata?.stripeSessionId;
        const txnId = charge.metadata?.transactionId;
        await service.markRefunded({
          stripeSessionId: sessionId,
          transactionId: txnId,
          reason: "Charge refunded",
        });
        break;
      }
      default:
        // Ignore unhandled event types
        break;
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    return next(err);
  }
};

/* -------------------------------- History -------------------------------- */

exports.history = async (req, res, next) => {
  try {
    const data = await service.listPayments(req.user, req.query);
    return ok(res, data, "Payment history fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const data = await service.getPaymentById(req.user, req.params.id);
    return ok(res, data, "Transaction fetched");
  } catch (err) {
    return next(err);
  }
};
