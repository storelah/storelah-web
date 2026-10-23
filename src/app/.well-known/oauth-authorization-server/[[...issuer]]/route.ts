import { authorizationServerMetadata } from "@/lib/mcp/discovery";

/** RFC 8414 metadata of the issuer <origin>/api/auth (src/lib/mcp/discovery.ts). */
async function handle(request: Request, ctx: RouteContext<"/.well-known/oauth-authorization-server/[[...issuer]]">) {
  return authorizationServerMetadata(request, (await ctx.params).issuer);
}

export const GET = handle;
export const HEAD = handle;
