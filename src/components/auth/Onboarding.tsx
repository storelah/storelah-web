"use client";

import Stepper, { Step } from "@/components/reactbits/Stepper";
import { Modal } from "@/components/ui/Modal";
import { StepArt } from "./StepArt";
import { useStoredValue, writeStored } from "@/lib/browser-storage";

const KEY = "storelah:onboarded";
const STEPS = ["Pick a template, say how you use it", "Select your built app", "Speak to your app", "Improve your app"];

/** Shown once per browser, on the first visit. Never rendered on the server. */
export function Onboarding() {
  const seen = useStoredValue("local", KEY);
  const done = () => writeStored("local", KEY, "1");

  return (
    <Modal open={seen === null} onClose={done} label="How storelah works">
      <Stepper
        className="flex flex-col"
        initialStep={1}
        onFinalStepCompleted={done}
        nextButtonText="Next"
        backButtonText="Back"
        stepCircleContainerClassName="max-w-none border-0!"
        stepContainerClassName="px-0! pt-4!"
        contentClassName="px-0!"
        footerClassName="px-0! pb-0!"
      >
        {STEPS.map((title, i) => (
          <Step key={title}>
            <StepArt step={i + 1} />
            <p className="text-xs text-ink-3">Step {i + 1}</p>
            <h2 className="text-2xl tracking-tight text-ink">{title}</h2>
          </Step>
        ))}
      </Stepper>
    </Modal>
  );
}
