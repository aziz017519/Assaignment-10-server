const service = require("./service");
const { ok } = require("../../utils/responses");

/* --------------------------------- Create -------------------------------- */
exports.create = async (req, res, next) => {
  try {
    const data = await service.createBooking(req.user, req.body);
    return ok(res, data, "Booking created successfully. Awaiting manager confirmation.", 201);
  } catch (err) {
    return next(err);
  }
};

/* ---------------------------------- Reads -------------------------------- */
exports.list = async (req, res, next) => {
  try {
    const data = await service.listBookings(req.user, req.query);
    return ok(res, data, "Bookings fetched");
  } catch (err) {
    return next(err);
  }
};

exports.events = async (req, res, next) => {
  try {
    const data = await service.listEvents(req.user, req.query);
    return ok(res, data, "Events fetched");
  } catch (err) {
    return next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const doc = await service.getBookingById(req.params.id, req.user);
    return ok(res, service.present(doc), "Booking fetched");
  } catch (err) {
    return next(err);
  }
};

/* ------------------------------- Status flow ----------------------------- */
exports.updateStatus = async (req, res, next) => {
  try {
    const data = await service.updateStatus(req.params.id, req.user, req.body.status);
    return ok(res, data, `Booking status changed to ${req.body.status}`);
  } catch (err) {
    return next(err);
  }
};

/* --------------------------------- Report -------------------------------- */
exports.report = async (req, res, next) => {
  try {
    const data = await service.reportBooking(req.params.id, req.user, req.body.reason);
    return ok(res, data, "Booking flagged for review");
  } catch (err) {
    return next(err);
  }
};
