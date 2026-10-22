import { openIdConfiguration } from "@/lib/mcp/discovery";

/** The OpenID discovery probe for the issuer <origin>/api/auth, answered with its RFC 8414 document (src/lib/mcp/discovery.ts). */
async function handle(request: Request, ctx: RouteContext<"/.well-known/openid-configuration/[[...issuer]]">) {
  return openIdConfiguration(request, (await ctx.params).issuer);
}

export const GET = handle;
export const HEAD = handle;
