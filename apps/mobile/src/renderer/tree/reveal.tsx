// `reveal`: its children, while its condition holds.
import { holds } from "@storelah/shared/blocks/bind";

import { Kids, useBound, type BlockProps } from "./bind";

export function RevealBlock({ node }: BlockProps) {
  const scope = useBound(node);
  return holds(node.open, scope) ? <Kids kids={node.kids} /> : null;
}
