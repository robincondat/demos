import { createNavigationContext } from "../../../shared/scripts/navigation-context.js";
import { destinations } from "./platform-catalog.js";

const context = createNavigationContext({ id: "tim", destinations });
context.clearPending();
context.bindLinks(document.querySelector(".platform-list"), "a");
