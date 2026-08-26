import githubTools from "@github-tools/eve-extension";
import { GITHUB_CONNECTOR } from "../lib/config.ts";

export default githubTools({
  connector: GITHUB_CONNECTOR,
  include: [
    "getRepository",
    "getRepositoryTree",
    "getFileContent",
    "searchCode",
    "listCommits",
    "getCommit",
    "compareCommits",
    "getPullRequestContext",
    "listPullRequestFiles",
    "listCheckRuns",
    "getCiFailureContext",
  ],
});
