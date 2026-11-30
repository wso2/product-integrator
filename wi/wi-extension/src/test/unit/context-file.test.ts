/**
 * Copyright (c) 2026, WSO2 LLC. (https://www.wso2.com) All Rights Reserved.
 *
 * WSO2 LLC. licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied. See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import * as assert from "assert";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import * as yaml from "js-yaml";
import { window } from "vscode";
import { contextFilePath, findContextFile, holdsEarlierLinks, linkContext, localContextEntry, readContextEntries, unlinkContext, writeContextEntries } from "../../cloud/context-file";
import { confirmReplacingEarlierLinks } from "../../cloud/context-link";

describe("context file (.wso2/context.yaml)", () => {
	let root: string;
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "wi-context-"));
	});
	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it("writes the v2 document under .wso2 and ignores the Choreo-era .choreo file and v1 list", () => {
		mkdirSync(join(root, ".choreo"));
		writeFileSync(join(root, ".choreo", "context.yaml"), yaml.dump([{ org: "acme", project: "orders" }]));
		assert.strictEqual(findContextFile(root), undefined);
		assert.deepStrictEqual(readContextEntries(root), []);

		mkdirSync(join(root, ".wso2"));
		writeFileSync(contextFilePath(root), yaml.dump([{ org: "acme", project: "orders" }]));
		assert.deepStrictEqual(readContextEntries(root), [], "a v1 list is not read");

		linkContext(root, { org: "acme", project: "orders", env: "development" });

		const written = yaml.load(readFileSync(contextFilePath(root), "utf8")) as { version: number; contexts: unknown[] };
		assert.strictEqual(written.version, 2);
		assert.deepStrictEqual(written.contexts, [{ org: "acme", project: "orders", env: "development" }]);
	});

	it("links a second project and unlinks the first", () => {
		linkContext(root, { org: "acme", project: "orders" });
		linkContext(root, { org: "acme", project: "billing" });
		assert.deepStrictEqual(
			readContextEntries(root).map((entry) => entry.project),
			["orders", "billing"],
		);
		unlinkContext([root], { org: "acme", project: "orders" });
		assert.deepStrictEqual(
			readContextEntries(root).map((entry) => entry.project),
			["billing"],
		);
		unlinkContext([root], { org: "acme", project: "billing" });
		assert.ok(!existsSync(contextFilePath(root)), "an empty document is removed");
		assert.ok(!existsSync(join(root, ".wso2")), "and so is the directory it left empty");
	});

	it("updates an entry in place instead of duplicating it", () => {
		linkContext(root, { org: "acme", project: "orders" });
		linkContext(root, { org: "acme", project: "orders", env: "staging" });
		assert.deepStrictEqual(readContextEntries(root), [{ org: "acme", project: "orders", env: "staging" }]);
	});

	it("finds the entry marked local, which a deploy turns into a project", () => {
		writeContextEntries(root, [
			{ org: "acme", project: "orders" },
			{ org: "acme", project: "new-thing", local: true },
		]);
		assert.deepStrictEqual(localContextEntry(root), { org: "acme", project: "new-thing", local: true });
	});

	it("treats an unreadable file as no context", () => {
		mkdirSync(join(root, ".wso2"));
		writeFileSync(contextFilePath(root), "version: 2\ncontexts: [\n");
		assert.deepStrictEqual(readContextEntries(root), []);
	});

	it("tells the list an earlier version linked projects with from what a link here does not replace", () => {
		assert.strictEqual(holdsEarlierLinks(root), false, "no file");
		mkdirSync(join(root, ".wso2"));
		writeFileSync(contextFilePath(root), yaml.dump([{ org: "acme", project: "shop", local: true }]));
		assert.strictEqual(holdsEarlierLinks(root), false, "a project not yet created is no link");
		writeFileSync(contextFilePath(root), yaml.dump({ version: 2, contexts: [{ org: "acme", project: "shop" }] }));
		assert.strictEqual(holdsEarlierLinks(root), false, "the versioned document is kept, not replaced");
		writeFileSync(contextFilePath(root), yaml.dump([{ org: "acme", project: "shop" }]));
		assert.strictEqual(holdsEarlierLinks(root), true);
		writeFileSync(contextFilePath(root), yaml.dump({ org: "acme", project: "shop" }));
		assert.strictEqual(holdsEarlierLinks(root), true, "the single-entry form before the list");
	});

	it("leaves an earlier version's list as it is when a project is unlinked", () => {
		mkdirSync(join(root, ".wso2"));
		const list = yaml.dump([{ org: "acme", project: "shop" }, { org: "acme", project: "orders" }]);
		writeFileSync(contextFilePath(root), list);
		unlinkContext([root], { org: "acme", project: "shop" });
		assert.strictEqual(readFileSync(contextFilePath(root), "utf8"), list);
		assert.strictEqual(localContextEntry(root), undefined, "nor is a project not yet created read from it");
	});

	it("asks before replacing an earlier version's links, and only then", async () => {
		const asked: string[] = [];
		const original = window.showWarningMessage;
		let answer: string | undefined;
		(window as { showWarningMessage: unknown }).showWarningMessage = async (message: string) => {
			asked.push(message);
			return answer;
		};
		try {
			assert.strictEqual(await confirmReplacingEarlierLinks(root, "Choreo Cloud"), true);
			assert.strictEqual(asked.length, 0, "nothing to replace, nothing asked");

			mkdirSync(join(root, ".wso2"));
			writeFileSync(contextFilePath(root), yaml.dump([{ org: "acme", project: "shop" }]));
			assert.strictEqual(await confirmReplacingEarlierLinks(root, "Choreo Cloud"), false, "dismissed");
			assert.match(asked[0], /context\.yaml links this repository .* Choreo Cloud project replaces those links/);
			answer = "Replace Links";
			assert.strictEqual(await confirmReplacingEarlierLinks(root, "Choreo Cloud"), true);

			linkContext(root, { org: "acme", project: "orders" });
			asked.length = 0;
			assert.strictEqual(await confirmReplacingEarlierLinks(root, "Choreo Cloud"), true);
			assert.strictEqual(asked.length, 0, "the document written is not asked about again");
		} finally {
			(window as { showWarningMessage: unknown }).showWarningMessage = original;
		}
	});
});
