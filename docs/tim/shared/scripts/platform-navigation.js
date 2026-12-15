import { mountPlatformNavigation } from "../../../shared/components/platform-navigation.js";
import { platforms, timRoot } from "./platform-catalog.js";

await mountPlatformNavigation({
  id: "tim",
  course: "TIM",
  root: timRoot,
  platforms,
});
