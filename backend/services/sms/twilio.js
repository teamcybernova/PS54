// Sends SMS with Twilio. To use another company, write a file like this one with the same
// send(phone, text) and add it to PROVIDERS in ../smsService.js.
const NOT_REACHED = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"];

export const createTwilio = ({ url = "https://api.twilio.com", sid, token, from }) => ({
  name: "twilio",
  isTest: false,
  // An error with canRetry means: it was certainly not sent.
  async send(phone, text) {
    let response;
    try {
      response = await fetch(`${url}/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64") },
        body: new URLSearchParams({ To: phone, From: from, Body: text }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw Object.assign(new Error("Twilio did not answer."), { canRetry: NOT_REACHED.includes(error.cause?.code) });
    }
    if (response.ok) return;
    const { message } = await response.json().catch(() => ({}));
    throw Object.assign(new Error(`Twilio refused it (${response.status}): ${message ?? ""}`), { canRetry: response.status === 429 });
  },
});
