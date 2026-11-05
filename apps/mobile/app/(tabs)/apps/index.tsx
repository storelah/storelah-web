import { HomeScreen } from "@/features/home/HomeScreen";

// The first screen after sign-in (app/index.tsx sends "ready" here): the selected app at a glance, its Today, and the
// capture orb. Each app's page is pushed over it ([slug].tsx).
export default function Home() {
  return <HomeScreen />;
}
