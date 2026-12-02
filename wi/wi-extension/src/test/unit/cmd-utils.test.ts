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
import { LoginError, RESOURCE_NAME } from "@wso2/wso2-cloud-client";
import { window } from "vscode";
import type { CloudBackend } from "../../cloud/backend/port";
import { moveToWorkspaceOrganization, selectOrganizationInEditor, toResourceName } from "../../cloud/cmds/cmd-utils";
import { ext } from "../../extensionVariables";

describe("toResourceName", () => {
	it("derives a name the platform accepts from what a person typed", () => {
		assert.strictEqual(toResourceName("  Orders API (v2)! "), "orders-api-v2");
	});

	it("does not end on a hyphen where the name is cut", () => {
		const name = toResourceName(`${"a".repeat(62)} b`);
		assert.strictEqual(name, "a".repeat(62));
		assert.ok(RESOURCE_NAME.test(name));
	});
});

describe("selectOrganizationInEditor", () => {
	const showQuickPick = window.showQuickPick;
	const showWarningMessage = window.showWarningMessage;
	const { backend, authProvider } = ext;
	const log = ext.log;
	let moves: string[];
	let logged: string[];
	let warned: string[];
	let current: string;
	let organizations: { id: number; handle: string; name: string }[];
	let offered: { label: string; description?: string }[];
	let answer: string | undefined;

	beforeEach(() => {
		moves = [];
		logged = [];
		warned = [];
		current = "acme";
		organizations = [
			{ id: 1, handle: "acme", name: "Acme" },
			{ id: 2, handle: "beta", name: "Beta" },
		];
		offered = [];
		answer = undefined;
		ext.backend = {
			switchesOrganizationInEditor: true,
			organizations: async () => organizations,
			workspaceOrganization: () => "beta",
			changeOrganization: async (handle: string) => {
				if (handle === "gone") {
					throw new Error("not a member");
				}
				moves.push(handle);
				current = handle;
			},
		} as unknown as CloudBackend;
		ext.authProvider = {
			get org() {
				return { handle: current, name: current };
			},
			initAuth: async (): Promise<undefined> => undefined,
		} as never;
		ext.log = (message: string) => {
			logged.push(message);
		};
		(window as { showWarningMessage: unknown }).showWarningMessage = async (message: string): Promise<void> => void warned.push(message);
		(window as { showQuickPick: unknown }).showQuickPick = async (items: { label: string; description?: string; org: { handle: string } }[]) => {
			offered = items;
			return items.find((item) => item.org.handle === answer);
		};
	});

	afterEach(() => {
		(window as { showQuickPick: unknown }).showQuickPick = showQuickPick;
		(window as { showWarningMessage: unknown }).showWarningMessage = showWarningMessage;
		ext.backend = backend;
		ext.authProvider = authProvider;
		ext.log = log;
	});

	it("moves to the workspace's organization without asking", async () => {
		assert.strictEqual(await selectOrganizationInEditor("Select organization", "beta"), true);
		assert.deepStrictEqual([offered, moves], [[], ["beta"]]);
	});

	it("asks when the workspace names no organization of the person's, and moves to the one picked", async () => {
		answer = "beta";
		assert.strictEqual(await selectOrganizationInEditor("Select organization", "gone"), true);
		assert.deepStrictEqual(offered.map((item) => [item.label, item.description]), [["Acme", "Current"], ["Beta", "beta"]]);
		assert.deepStrictEqual(moves, ["beta"]);
	});

	it("stays when the current organization is picked, and stops when nothing is", async () => {
		answer = "acme";
		assert.strictEqual(await selectOrganizationInEditor("Select organization"), true);
		answer = undefined;
		assert.strictEqual(await selectOrganizationInEditor("Select organization"), false);
		assert.deepStrictEqual(moves, []);
	});

	it("asks nothing with one organization or none", async () => {
		organizations = [{ id: 2, handle: "beta", name: "Beta" }];
		assert.strictEqual(await selectOrganizationInEditor("Select organization"), true);
		organizations = [];
		assert.strictEqual(await selectOrganizationInEditor("Select organization"), true);
		assert.deepStrictEqual([offered, moves], [[], ["beta"]]);
	});

	it("stops when the session is not in the organization after the move", async () => {
		ext.backend.changeOrganization = async (handle: string) => {
			moves.push(handle);
		};
		await assert.rejects(selectOrganizationInEditor("Select organization", "beta"), /Could not switch to the organization Beta/);
	});

	it("follows the workspace's organization, but asks nothing, where the platform signs in to change organization", async () => {
		(ext.backend as { switchesOrganizationInEditor?: boolean }).switchesOrganizationInEditor = false;
		answer = "beta";
		assert.strictEqual(await selectOrganizationInEditor("Select organization"), true);
		assert.strictEqual(await selectOrganizationInEditor("Select organization", "gone"), true);
		assert.deepStrictEqual([offered, moves], [[], []]);
		assert.deepStrictEqual(warned, ["This workspace was created for the organization gone, which you are not in. It is linked in acme."]);
		assert.strictEqual(await selectOrganizationInEditor("Select organization", "beta"), true);
		assert.deepStrictEqual([offered, moves], [[], ["beta"]]);
	});

	it("does not read the organizations when the session is in the workspace's organization", async () => {
		ext.backend.organizations = async () => {
			throw new Error("the list is down");
		};
		assert.strictEqual(await selectOrganizationInEditor("Select organization", "acme"), true);
		assert.deepStrictEqual([offered, moves], [[], []]);
	});

	it("asks nothing and moves nowhere where the platform lists no organizations", async () => {
		const bare = ext.backend as { organizations?: unknown; workspaceOrganization?: unknown };
		bare.organizations = undefined;
		bare.workspaceOrganization = undefined;
		assert.strictEqual(await selectOrganizationInEditor("Select organization", "beta"), true);
		await moveToWorkspaceOrganization("/workspace");
		assert.deepStrictEqual([offered, moves], [[], []]);
	});

	it("moves to the organization a new workspace was created for, and stays when it cannot", async () => {
		await moveToWorkspaceOrganization("/workspace");
		assert.deepStrictEqual(moves, ["beta"]);
		(ext.backend as { workspaceOrganization?: (dir: string) => string }).workspaceOrganization = () => "gone";
		await moveToWorkspaceOrganization("/workspace");
		assert.deepStrictEqual([moves, current], [["beta"], "beta"]);
		assert.deepStrictEqual(logged, ["Not moving to the workspace's organization gone: not a member"]);
	});

	it("stops when the sign-in the move needs is given up on, or fails", async () => {
		for (const reason of ["cancelled", "timed_out"] as const) {
			ext.backend.changeOrganization = async () => {
				throw new LoginError(reason, "no sign-in");
			};
			await assert.rejects(moveToWorkspaceOrganization("/workspace"), LoginError);
		}
		assert.deepStrictEqual([moves, logged], [[], []]);
	});
});
