import { parentPort, workerData } from "node:worker_threads";
import { review } from "./engine.mjs";

const { text, family, packet } = workerData;
parentPort.postMessage(JSON.parse(review(text, family, packet)));
