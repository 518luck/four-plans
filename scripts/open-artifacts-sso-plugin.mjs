/**
 * Open Artifacts Host plugin: signs in the portal user identified by the
 * Worker proxy. Every portal user gets their own Host account (provider
 * `plugin:four-plans-sso`, subject `portal-user-<id>`), never a shared owner.
 *
 * The Worker sends the shared secret and identity headers only after checking
 * the portal session, and strips any client-supplied copies before forwarding.
 * The Host must stay reachable only through the portal Worker.
 */
import { timingSafeEqual } from "node:crypto";

const text = (request, name) => request.headers.get(name)?.trim() || null;

export default {
  id: "four-plans-sso",
  apiVersion: 1,
  name: "Four Plans SSO",
  version: "1.0.0",
  description:
    "Signs each Four Plans user in from the signed headers set by the portal Worker.",
  config: {
    secret: {
      type: "secret",
      description: "Shared secret the portal Worker sends.",
    },
    secretHeader: {
      type: "string",
      default: "x-four-plans-sso",
      description: "Header carrying the shared secret.",
    },
    userHeader: {
      type: "string",
      default: "x-four-plans-user",
      description: "Header carrying the portal user's stable subject.",
    },
    emailHeader: {
      type: "string",
      default: "x-four-plans-email",
      description: "Header carrying the portal user's synthetic address.",
    },
    nameHeader: {
      type: "string",
      default: "x-four-plans-name",
      description: "Header carrying the URL-encoded display name.",
    },
  },
  validate(config) {
    if (!config.secret || config.secret.length < 24)
      return "set secret to at least 24 characters.";
  },
  auth: {
    async authenticate({ request }, ctx) {
      const config = ctx.config;
      const given = text(request, config.secretHeader);
      if (!given || given.length !== config.secret.length) return null;
      if (
        !timingSafeEqual(
          Buffer.from(given, "utf8"),
          Buffer.from(config.secret, "utf8"),
        )
      )
        return null;
      const subject = text(request, config.userHeader);
      const email = text(request, config.emailHeader);
      if (!subject || !email) return null;
      const rawName = text(request, config.nameHeader);
      let name;
      try {
        name = rawName ? decodeURIComponent(rawName) : undefined;
      } catch {
        name = undefined;
      }
      return {
        subject,
        email: email.toLowerCase(),
        emailVerified: true,
        ...(name ? { name } : {}),
      };
    },
  },
};
