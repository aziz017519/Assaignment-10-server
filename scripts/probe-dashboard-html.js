/* Fetch dashboard HTML documents with a real session cookie (read-only probe). */
const AUTH = "http://localhost:3000/api/auth";

async function signIn() {
  const res = await fetch(`${AUTH}/sign-in/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
    body: JSON.stringify({ email: "uiflow.manager@example.com", password: "UiFlow#2026" }),
    redirect: "manual",
  });
  if (!res.ok) throw new Error(`sign-in ${res.status}: ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

async function main() {
  const cookie = await signIn();
  const urls = process.argv.slice(2);
  for (const url of urls) {
    const started = Date.now();
    const res = await fetch(url, { headers: { Cookie: cookie }, redirect: "manual" });
    const html = await res.text();
    const ms = Date.now() - started;
    console.log(`\n${url}`);
    console.log(`  status=${res.status} loc=${res.headers.get("location") ?? "-"} ms=${ms} len=${html.length}`);
    console.log(`  rootLoading=${html.includes("h-10 w-2/3 max-w-lg")} editSkeleton=${html.includes("h-8 w-56")} myPackages=${html.includes("My packages")} pendingMarker=${html.includes("$~")} flightSegs=${(html.match(/self\.__next_f\.push/g) || []).length}`);
  }
}

main().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
