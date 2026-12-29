import { defineTool } from "eve/tools";
import { z } from "zod";
import { createMagicLink } from "../../db/repo";
import { appContext } from "../../lib/deps";
import { resolveUser } from "../lib/user";

export default defineTool({
  description: "Genera un link de acceso al panel web para este usuario. Vence en 15 minutos y sirve una sola vez.",
  inputSchema: z.object({}),
  label: { start: () => "Generando el link al panel" },
  async execute(_input, ctx) {
    const user = await resolveUser(ctx.session.auth.current);
    const { db, config } = appContext();
    return { url: await createMagicLink(db, user.id, config.appUrl), expiresInMinutes: 15 };
  },
});
