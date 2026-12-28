import assert from "node:assert/strict";
import test from "node:test";
import { createReferenceReader, pageText, referenceHostsFromEnv } from "./reference-reader.js";

const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });

function reader(respond: (url: string) => Response) {
  const asked: string[] = [];
  const read = createReferenceReader({
    hosts: ["docs.github.com"],
    files: {
      readFile: async ({ repository, commit, path }) => {
        asked.push(`${repository}@${commit}:${path}`);
        return { text: "# Sikuttar", url: "x" };
      },
    },
    fetchImpl: (async (url: URL) => {
      asked.push(url.href);
      return respond(url.href);
    }) as unknown as typeof fetch,
  });
  return { read, asked };
}

test("a listed official page is read as text", async () => {
  const { read } = reader(() =>
    html("<title>T | Docs</title><nav>menu</nav><main><h1>クローン &amp; 編集</h1><script>x()</script><p>手順<b>1</b></p></main>"),
  );
  assert.deepEqual(
    await read({ url: "https://docs.github.com/ja/clone#top", source: null }),
    {
      kind: "read",
      type: "web",
      url: "https://docs.github.com/ja/clone",
      title: "クローン & 編集",
      text: "クローン & 編集\n手順1",
    },
  );
});

test("other hosts are never asked, not even through a redirect", async () => {
  const { read, asked } = reader(
    () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }),
  );
  const refused = { kind: "rejected", reason: "host_not_listed" };
  for (const url of [
    "http://docs.github.com/ja",
    "https://docs.github.com.evil.example/",
    "https://docs.github.com:8443/",
    "https://user@docs.github.com/",
    "https://localhost/",
  ]) {
    assert.deepEqual(await read({ url, source: null }), refused, url);
  }
  assert.deepEqual(asked, []);
  assert.deepEqual(await read({ url: "https://docs.github.com/ja", source: null }), refused);
  assert.deepEqual(asked, ["https://docs.github.com/ja"]);
});

test("on GitHub only files the product allows are read", async () => {
  const { read, asked } = reader(() => html(""));
  const source = { repository: "NPCdotcom/Sikuttar", paths: ["docs/"] };
  const ok = await read({
    url: "https://github.com/npcdotcom/sikuttar/blob/main/docs/a%20b.md?plain=1",
    source,
  });
  assert.ok(ok.kind === "read" && ok.type === "github" && ok.title === "docs/a b.md");
  assert.deepEqual(asked, ["NPCdotcom/Sikuttar@main:docs/a b.md"]);
  for (const url of [
    "https://github.com/other/repo/blob/main/README.md",
    "https://github.com/NPCdotcom/Sikuttar",
    "https://github.com/NPCdotcom/Sikuttar/blob/main/..%2F..%2F..%2Fother%2Frepo",
  ]) {
    assert.deepEqual(await read({ url, source }), {
      kind: "rejected",
      reason: "not_product_file",
    });
  }
  const readme = "https://github.com/NPCdotcom/Sikuttar/blob/main/README.md";
  for (const [url, allowed] of [
    [readme, source],
    [readme, null],
    ["https://github.com/NPCdotcom/Sikuttar/blob/main/docs/.env", source],
  ] as const) {
    assert.deepEqual(await read({ url, source: allowed }), {
      kind: "rejected",
      reason: "not_allowed",
    });
  }
  assert.equal(asked.length, 1);
});

test("bad addresses and unreadable pages are refused", async () => {
  const { read } = reader(() => new Response("{}", { headers: { "content-type": "application/json" } }));
  assert.deepEqual(await read({ url: "nope", source: null }), { kind: "rejected", reason: "invalid_url" });
  assert.deepEqual(await read({ url: "https://docs.github.com/a", source: null }), { kind: "rejected", reason: "unreadable" });
});

test("hosts come from the setting, with a default", () => {
  assert.deepEqual(referenceHostsFromEnv({ REFERENCE_HOSTS: " A.example , b.example" }), ["a.example", "b.example"]);
  assert.ok(referenceHostsFromEnv({}).includes("docs.github.com"));
  assert.equal(pageText("<p>no body</p>").text, "");
});

test("the text starts at the heading, not at the buttons above it", () => {
  assert.equal(
    pageText("<main><button>Print</button><p>Sign in</p><h1>Queues</h1><p>Body</p></main>").text,
    "Queues\nBody",
  );
  assert.equal(pageText("<main><p>No heading</p></main>").text, "No heading");
});
