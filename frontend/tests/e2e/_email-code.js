/* global json, http, output, MAILPIT_URL */
// Reads the newest sign-in code from Mailpit in the local Supabase stack (T102). Maestro's
// runScript has `http`; MAILPIT_URL is passed with -e, e.g. http://10.0.2.2:54324 on an emulator.
const list = json(http.get(`${MAILPIT_URL}/api/v1/messages?limit=1`).body);
const id = list.messages[0].ID;
const message = json(http.get(`${MAILPIT_URL}/api/v1/message/${id}`).body);
output.code = /\b(\d{6,10})\b/.exec(message.Text)[1];
