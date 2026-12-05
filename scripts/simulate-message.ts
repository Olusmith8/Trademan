// Dev helper: send a message as another user so live updates can be checked in an open browser tab.
// Usage: npx tsx --conditions=react-server --env-file=.env scripts/simulate-message.ts <threadId> <senderUserId> "<text>"
import { sendMessage } from "../lib/domain";
const [threadId, senderId, text] = process.argv.slice(2);
sendMessage(senderId, threadId, text).then(() => { console.log("sent"); process.exit(0); }, (e) => { console.error(e.message); process.exit(1); });
