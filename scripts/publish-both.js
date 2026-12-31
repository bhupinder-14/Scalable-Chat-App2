// Run from a clean checkout of either repo. Never overwrite divergent work.
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const repos = ["Scalable-Chat-App", "Scalable-Chat-App2"].map(name =>
    "https://github.com/bhupinder-14/" + name + ".git");

if (git("branch", "--show-current") !== "main" || git("status", "--porcelain")) {
    throw new Error("Use a clean main branch with the tested changes committed.");
}
const tree = git("rev-parse", "HEAD^{tree}");
function fetchMain(url) {
    git("fetch", "--no-tags", url, "refs/heads/main");
    return git("rev-parse", "FETCH_HEAD");
}
const heads = repos.map(fetchMain);
const common = heads.find(head => {
    try { git("merge-base", "--is-ancestor", head, "HEAD"); return true; }
    catch { return false; }
});
if (!common) throw new Error("Update your local main branch first.");
const targets = heads.map(head => {
    if (git("rev-parse", head + "^{tree}") === tree) return null;
    try { git("merge-base", "--is-ancestor", head, "HEAD"); return "HEAD"; }
    catch {
        if (git("rev-parse", head + "^{tree}") !== git("rev-parse", common + "^{tree}")) {
            throw new Error("The repositories differ. Reconcile both histories before publishing.");
        }
        return git("commit-tree", tree, "-p", head, "-m", "Mirror " + git("rev-parse", "HEAD"));
    }
});
for (const [i, url] of repos.entries()) {
    if (targets[i]) git("push", url, targets[i] + ":refs/heads/main");
    if (git("rev-parse", fetchMain(url) + "^{tree}") !== tree) throw new Error("Verification failed for " + url);
    console.log("Verified", url, tree);
}
