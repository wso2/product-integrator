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
import { window } from "vscode";
import type { CloudClient } from "@wso2/wso2-cloud-client";
import { CHOREO_CLOUD_LABEL, CHOREO_CLOUD_PLATFORM, type ChoreoCloudBackendDeps, choreoCloudBackend } from "../../cloud/backend/choreo-cloud";

function backendWith(projects: Partial<CloudClient["projects"]>, components: Partial<CloudClient["components"]> = {}, deps: Partial<ChoreoCloudBackendDeps> = {}) {
	const cloud = { projects, components } as unknown as CloudClient;
	return choreoCloudBackend({
		cloud: () => cloud,
		consoleUrl: () => "https://console.example.invalid",
		orgHandle: () => "acme",
		sourceControl: {} as ChoreoCloudBackendDeps["sourceControl"],
		submit: async () => ({ created: [], failed: [], total: 0 }),
		projectForLocalEntry: async (): Promise<undefined> => undefined,
		reselectOrganization: async () => undefined,
		...deps,
	});
}

describe("Choreo Cloud backend", () => {
	it("names the platform as the switch and the messages do", () => {
		const backend = backendWith({});
		assert.strictEqual(backend.platform, CHOREO_CLOUD_PLATFORM);
		assert.strictEqual(backend.label, CHOREO_CLOUD_LABEL);
	});

	it("creates a project under the free name the platform suggests", async () => {
		const created: unknown[] = [];
		const backend = backendWith({
			checkHandler: async () => ({ handlerUnique: false, alternateHandlerCandidate: "my-app-2" }) as never,
			create: async (request) => {
				created.push(request);
				return { id: request.name } as never;
			},
		});
		const project = await backend.projects.create("My App");
		assert.strictEqual(project.id, "my-app-2");
		assert.deepStrictEqual(created, [{ name: "my-app-2", displayName: "My App" }]);
	});

	it("creates under the typed name when the check fails, and refuses a name the platform does not accept", async () => {
		const backend = backendWith({
			checkHandler: async () => {
				throw new Error("down");
			},
			create: async (request) => ({ id: request.name }) as never,
		});
		assert.strictEqual((await backend.projects.create("My App")).id, "my-app");
		await assert.rejects(backend.projects.create("---"), /not a name the platform accepts/);
	});

	it("passes integration calls through with the project", async () => {
		const calls: string[] = [];
		const backend = backendWith(
			{},
			{
				list: async (project) => {
					calls.push(`list ${project}`);
					return [];
				},
				delete: async (name, project) => {
					calls.push(`delete ${name} ${project}`);
				},
			},
		);
		await backend.integrations.list("p1");
		await backend.integrations.delete("i1", "p1");
		assert.deepStrictEqual(calls, ["list p1", "delete i1 p1"]);
	});

	it("links into the console under the organization signed in to", () => {
		const backend = backendWith({});
		assert.strictEqual(backend.links.console(), "https://console.example.invalid/integration/organizations/acme");
		assert.strictEqual(
			backend.links.console({ project: "p1", integration: "i1" }),
			"https://console.example.invalid/integration/organizations/acme/projects/p1/components/i1/overview",
		);
	});

	it("submits through today's create flow, and picks another organization by signing in again", async () => {
		const events: string[] = [];
		const backend = backendWith(
			{},
			{},
			{
				submit: async (request) => {
					events.push(`submit ${request.project.id}`);
					return { created: [], failed: [], total: 1 };
				},
				reselectOrganization: async () => {
					events.push("sign in");
				},
			},
		);
		await backend.creation.submit({ project: { id: "p1" } } as never);
		await backend.changeOrganization("42");
		assert.deepStrictEqual(events, ["submit p1", "sign in"]);
	});
});

describe("Choreo Cloud organizations", () => {
	const showQuickPick = window.showQuickPick;
	const organizations = [
		{ id: "ou-1", handle: "acme", name: "Acme" },
		{ id: "ou-2", handle: "beta", name: "Beta" },
	];
	let events: string[];
	let answer: string | undefined;
	/** The organization the session is in; a sign-in to one moves it there unless `lands` names another. */
	let handle: string;
	let lands: string | undefined;

	const backend = (deps: Partial<ChoreoCloudBackendDeps> = {}) =>
		backendWith(
			{},
			{},
			{
				orgHandle: () => handle,
				organizations: async () => organizations,
				signIn: async (options) => {
					events.push(`sign in ${JSON.stringify(options)}`);
					handle = lands ?? organizations.find((org) => org.id === options.organizationId)?.handle ?? handle;
				},
				reselectOrganization: async () => {
					events.push("sign in again");
				},
				listFailed: (error) => {
					events.push(`list failed: ${(error as Error).message}`);
				},
				...deps,
			},
		);

	beforeEach(() => {
		events = [];
		answer = undefined;
		handle = "acme";
		lands = undefined;
		(window as { showQuickPick: unknown }).showQuickPick = async (items: { org: { handle: string } }[]) => items.find((item) => item.org.handle === answer);
	});

	afterEach(() => {
		(window as { showQuickPick: unknown }).showQuickPick = showQuickPick;
	});

	it("signs in to the organization picked, and to none when the current one or nothing is", async () => {
		answer = "beta";
		assert.strictEqual(await backend().pickOrganization?.(), true);
		assert.strictEqual(await backend().pickOrganization?.(), false, "beta is the current one now");
		answer = undefined;
		assert.strictEqual(await backend().pickOrganization?.(), false);
		assert.deepStrictEqual(events, ['sign in {"organizationId":"ou-2"}']);
	});

	it("does not report a move when the session stayed where it was", async () => {
		answer = "beta";
		lands = "acme";
		assert.strictEqual(await backend().pickOrganization?.(), false);
	});

	it("moves to an organization named by id or handle, signs in to none it is in, and refuses one the person is not in", async () => {
		const cloud = backend();
		await cloud.changeOrganization("ou-2");
		await cloud.changeOrganization("beta");
		handle = "acme";
		await cloud.changeOrganization("beta");
		await assert.rejects(cloud.changeOrganization("gone"), /do not belong/);
		assert.deepStrictEqual(events, ['sign in {"organizationId":"ou-2"}', 'sign in {"organizationId":"ou-2"}']);
		assert.deepStrictEqual(await cloud.organizations?.(), organizations);
	});

	it("asks the identity provider for a new sign-in, saying why, when the organizations cannot be listed or none are", async () => {
		const failing = backend({
			organizations: async () => {
				throw new Error("403");
			},
		});
		assert.strictEqual(await failing.pickOrganization?.(), false, "the new sign-in stayed in the organization");
		lands = "beta";
		assert.strictEqual(await failing.pickOrganization?.(), true, "the new sign-in reached another organization");
		assert.strictEqual(await backend({ organizations: async () => [] }).pickOrganization?.(), false);
		assert.deepStrictEqual(events, [
			"list failed: 403",
			'sign in {"reselectOrganization":true}',
			"list failed: 403",
			'sign in {"reselectOrganization":true}',
			"list failed: The identity provider listed no organization.",
			'sign in {"reselectOrganization":true}',
		]);
	});

	it("lists none and signs in again where the editor cannot sign in to another organization", async () => {
		const cloud = backendWith({}, {}, { reselectOrganization: async () => void events.push("sign in again") });
		assert.strictEqual(cloud.organizations, undefined);
		assert.strictEqual(cloud.pickOrganization, undefined);
		await cloud.changeOrganization("ou-2");
		assert.deepStrictEqual(events, ["sign in again"]);
	});
});
