import { Onboarding } from "@/components/auth/Onboarding";
import { BuildPrompt } from "@/components/BuildPrompt";
import ParticleText from "@/components/reactbits/ParticleText";
import { getAccess } from "@/lib/access";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function BuildPage() {
  const access = await getAccess();
  return (
    <div className="pt-2 sm:pt-4">
      <Onboarding />
      <BuildPrompt
        signedIn={access.signedIn}
        admitted={access.signedIn && access.admitted}
        model={env.generateModelName()}
        title={
          <div role="heading" aria-level={1}>
            <ParticleText
              text="What's your new app like?"
              fontSize="clamp(2.25rem, 5.5vw, 3.25rem)"
              fontWeight={400}
              color="#0a0a0a"
              highlightColor="#8b8b94"
              glow={false}
              particleSize={2.2}
              density={2}
              scatter={120}
              pointerRepel={24}
              repelRadius={80}
              className="h-20 min-h-0! sm:h-24"
            />
          </div>
        }
      />
    </div>
  );
}
