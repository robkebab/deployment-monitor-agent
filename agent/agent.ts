import { defineAgent } from "eve";

export default defineAgent({
  compaction: {
    thresholdPercent: 0.7,
  },
  model: "zai/glm-5.2",
  modelContextWindowTokens: 200_000,
});
