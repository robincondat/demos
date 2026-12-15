import { mountPlatformNavigation } from "../../../shared/components/platform-navigation.js";
import { platforms, tdsRoot } from "./platform-catalog.js";

await mountPlatformNavigation({
  id: "tds",
  course: "TDS",
  root: tdsRoot,
  platforms,
});
