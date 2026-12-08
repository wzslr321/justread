import { createRoot } from "react-dom/client";
import { ReadingFeed } from "./feed.tsx";
import "./theme.css";

createRoot(document.getElementById("root")!).render(<ReadingFeed />);
