// TEST MODE: nothing is sent. The message is only written in the backend window.
export const createLog = () => ({
  name: "log",
  isTest: true,
  async send(phone, text) {
    if (!process.env.NODE_TEST_CONTEXT) console.log(`[SMS test mode, not sent] ...${phone.slice(-3)}: ${text}`);
  },
});
