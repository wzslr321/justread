import type { CallToolResult } from "@modelcontextprotocol/client";
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { readingRequestSchema, type ReadingRequest } from "../contract.ts";

declare global {
  interface Window {
    callReading(request: ReadingRequest): Promise<CallToolResult>;
    firstResult(request: ReadingRequest): Promise<CallToolResult>;
    deliver(request: ReadingRequest): Promise<void>;
    openedSource?: string;
    cancelReading(): Promise<void>;
    changeTheme(theme: "light" | "dark"): void;
  }
}

const frame = document.querySelector("iframe");
if (!frame?.contentWindow) throw new Error("Missing test iframe");
const capabilities = frame.hasAttribute("data-native-links")
  ? { serverTools: {} }
  : { serverTools: {}, openLinks: {} };
const host = new AppBridge(null, { name: "Reader test", version: "1" }, capabilities);
host.oncalltool = ({ arguments: args }) => window.callReading(readingRequestSchema.parse(args ?? {}));
if (capabilities.openLinks)
  host.onopenlink = async ({ url }) => {
    window.openedSource = url;
    return {};
  };
host.oninitialized = () => window.deliver({});
window.cancelReading = () => host.sendToolCancelled({ reason: "User cancelled" });
window.changeTheme = (theme) => host.setHostContext({ theme });
window.deliver = async (request) => {
  await host.sendToolInput({ arguments: request });
  await host.sendToolResult(await window.firstResult(request));
};
await host.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
frame.src = "/widget";
