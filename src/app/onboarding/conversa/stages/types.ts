import type { OnboardingStatus } from "@prisma/client";
import type { ProfileView } from "@/modules/agent-profile/fields";
import type { ChatMessage } from "@/modules/onboarding-chat/session";

/** Cada etapa depois (ou ao lado) da conversa é um componente com esta forma. */
export type StageProps = {
  profile: ProfileView;
  status: OnboardingStatus;
  onStatus: (status: OnboardingStatus) => void;
  onProfile: (profile: ProfileView) => void;
  onMessage: (message: ChatMessage) => void;
};
