import { type AuthFn, localDev } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { userIdFromRequest } from "../../lib/session";

/** The panel's chat: the browser sends our session cookie on the same domain. */
const appSession: AuthFn<Request> = async (request) => {
  const userId = await userIdFromRequest(request);
  if (!userId) return null;
  return { authenticator: "app", principalId: userId, principalType: "user", attributes: {} };
};

export default eveChannel({
  auth: [appSession, localDev()],
});
