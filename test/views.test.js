const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const ejs = require("ejs");

test("chat template escapes display data and loads only the external script", async () => {
    const file = path.join(__dirname, "..", "views", "index.ejs");
    const html = await ejs.renderFile(file, {
        groupname: "<script>alert(1)</script>",
        roomid: "507f1f77bcf86cd799439011",
        user: "<img src=x onerror=alert(1)>",
        userId: "507f1f77bcf86cd799439012",
        directory: {user: {displayName:"Demo"}, groups:[], conversations:[], users:[]}, previousmsgs: [{ messageId: "test-id", senderId: "507f1f77bcf86cd799439012", sender: "<b>name</b>", content: "<svg onload=alert(1)>" }],
    });
    assert.ok(!html.includes("<script>alert(1)</script>"));
    assert.ok(!html.includes("<img src=x onerror=alert(1)>"));
    assert.ok(!html.includes("<svg onload=alert(1)>"));
    assert.match(html, /<script src="\/scripts\/chat\.js"><\/script>/);
    assert.ok(!html.includes("<script>\n"));
});

test("registration errors keep the correct form visible and escape the alert", async () => {
    const auth = path.join(__dirname, "..", "views", "auth.ejs");
    const html = await ejs.renderFile(auth, { registering: true, error: "<b>taken</b>" });
    assert.match(html, /id="register" *>/);
    assert.match(html, /id="login" hidden/);
    assert.match(html, /role="alert">&lt;b&gt;taken/);
    assert.match(html, /autocomplete="new-password"/);
    assert.match(html, /href="\/styles\/auth.css"/);
});

test("the directory escapes names and exposes accessible chat controls", async () => {
    const home = path.join(__dirname, "..", "views", "home.ejs");
    const html = await ejs.renderFile(home, {
        groups: [{ _id: "1", name: "<script>evil()</script>" }],
        conversations: [], users: [], user: { displayName: "Dev", username: "dev" },
    });
    assert.ok(!html.includes("<script>evil()"));
    assert.match(html, /aria-label="Find a conversation"/);
    assert.match(html, /aria-label="Create room"/);
    assert.match(html, /href="\/chat\/1"/);
});

test("all EJS views compile with the data their routes provide", async () => {
    const views = path.join(__dirname, "..", "views");
    const cases = [
        ["auth.ejs", { error: null }],
        ["home.ejs", { groups: [], conversations: [], users: [], user: { _id: "507f1f77bcf86cd799439012", displayName: "Demo" } }],
        ["join.ejs", { roomid: "507f1f77bcf86cd799439011" }],
        ["group.ejs", {}],
        ["index.ejs", { groupname: "Demo", roomid: "507f1f77bcf86cd799439011", user: "Demo", userId: "507f1f77bcf86cd799439012", directory: {user: {displayName:"Demo"}, groups:[], conversations:[], users:[]}, previousmsgs: [] }],
    ];
    for (const [filename, data] of cases) {
        const output = await ejs.renderFile(path.join(views, filename), data);
        assert.ok(output.includes("<!DOCTYPE html>"), `${filename} did not render`);
    }
});
