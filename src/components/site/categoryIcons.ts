import type { IconName } from "./Icon";

/** Icon per repair category slug (catalogue); unknown slugs use "wrench". */
export const CATEGORY_ICON: Record<string, IconName> = {
  "screen-replacement": "screen",
  "battery-replacement": "battery",
  "charging-port": "plug",
  camera: "camera",
  speaker: "speaker",
  microphone: "mic",
  "back-glass": "backglass",
  "water-damage-inspection": "water",
  "software-troubleshooting": "software",
  "data-recovery-enquiry": "data",
  "other-hardware-repair": "wrench",
};
