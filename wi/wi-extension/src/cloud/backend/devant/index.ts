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

import { DEVANT_LABEL, DEVANT_PLATFORM } from "./label";
import { NotFoundError, NotSupportedError, type Organization, UnauthenticatedError } from "@wso2/wso2-cloud-client";
import type { DevantClient } from "@wso2/wso2-cloud-client/devant/vscode";
import type { ComponentKind, Project as DevantProject, IWso2PlatformExtensionAPI } from "@wso2/wso2-platform-core";
import type { DevantExtensionApiDeps } from "./extension-api";
import { window } from "vscode";
import { ext } from "../../../extensionVariables";
import type { CloudBackend } from "../port";
import { workspaceProjectDisplayName } from "../../cmds/cmd-utils";
import { legacyContextFiles, localContextEntry } from "./context-file";
import { submitDevantIntegrations } from "./create";
import { GITHUB_CALLBACK_PATH, authorizeGitHub, completeGitHubCallback, installGitHubApp } from "./github";
import { toComponent, toProject, toRepository } from "./mapping";

export { DEVANT_LABEL, DEVANT_PLATFORM };
/** What the platform pick says beside Devant, for someone choosing between it and Choreo Cloud. */
export const DEVANT_PLATFORM_HINT = "Your existing projects";

export interface DevantBackendDeps {
	/** The Devant client of the clients in use; undefined while another platform is. */
	client(): DevantClient | undefined;
	/** The organization signed in to. */
	org(): Organization | undefined;
	/** Builds the API WSO2 Integrator 5.1 exported, over this backend's client and what it listed last. */
	extensionApi?(deps: DevantExtensionApiDeps): IWso2PlatformExtensionAPI;
}

/**
 * Devant behind the port. Projects and integrations are addressed by handle and name, as on Choreo Cloud; the ids
 * Devant's API takes are looked up from what was listed last.
 */
export function devantCloudBackend(deps: DevantBackendDeps): CloudBackend {
	const projects = new Map<string, DevantProject>();
	const components = new Map<string, ComponentKind[]>();

	const client = (): DevantClient => {
		const devant = deps.client();
		if (!devant) {
			throw new NotSupportedError(`${DEVANT_LABEL} is not the platform in use.`, { reason: "platform_mismatch" });
		}
		return devant;
	};
	// What was listed belongs to the organization it was listed in.
	let listedIn: string | undefined;
	const org = (): Organization => {
		const current = deps.org();
		if (!current) {
			throw new UnauthenticatedError("no_session", `Sign in to ${DEVANT_LABEL} first.`);
		}
		if (current.handle !== listedIn) {
			projects.clear();
			components.clear();
			listedIn = current.handle;
		}
		return current;
	};
	/** Whether someone is signed in; what was listed in another organization is dropped first. */
	const signedIn = (): boolean => {
		if (!deps.org()) {
			return false;
		}
		org();
		return true;
	};
	const listProjects = async (): Promise<DevantProject[]> => {
		const list = await client().api.getProjects(org().id);
		projects.clear();
		for (const project of list) {
			projects.set(project.handler, project);
		}
		return list;
	};
	const project = async (handle: string): Promise<DevantProject> => {
		org();
		const found = projects.get(handle) ?? (await listProjects()).find((item) => item.handler === handle || item.id === handle);
		if (!found) {
			throw new NotFoundError(`${DEVANT_LABEL} has no project ${handle} in this organization.`);
		}
		return found;
	};
	const listComponents = async (projectHandle: string): Promise<ComponentKind[]> => {
		const devantProject = await project(projectHandle);
		const current = org();
		const list = await client().api.getComponentList({
			orgId: current.id,
			orgHandle: current.handle,
			projectId: devantProject.id,
			projectHandle: devantProject.handler,
		});
		components.set(projectHandle, list);
		return list;
	};
	const component = async (ref: string, projectHandle: string): Promise<ComponentKind> => {
		org();
		const matches = (item: ComponentKind) => item.metadata.name === ref || item.metadata.handler === ref || item.metadata.id === ref;
		const found = components.get(projectHandle)?.find(matches) ?? (await listComponents(projectHandle)).find(matches);
		if (!found) {
			throw new NotFoundError(`${DEVANT_LABEL} has no integration ${ref} in the project ${projectHandle}.`);
		}
		return found;
	};

	let legacyApi: IWso2PlatformExtensionAPI | undefined;

	return {
		get platformApis() {
			if (!deps.extensionApi) {
				return undefined;
			}
			legacyApi ??= deps.extensionApi({
				client,
				projectOf: (handle) => (signedIn() ? projects.get(handle) : undefined),
				componentOf: (projectHandle, name) => (signedIn() ? components.get(projectHandle)?.find((item) => item.metadata.name === name) : undefined),
			});
			return { devant: legacyApi };
		},
		platform: DEVANT_PLATFORM,
		label: DEVANT_LABEL,
		cacheNamespace: `${DEVANT_PLATFORM}:`,
		gitProviders: ["github", "bitbucket", "gitlab-server"],
		deploysOnCreate: true,
		switchesOrganizationInEditor: true,
		projects: {
			list: async () => (await listProjects()).map(toProject),
			create: async (displayName) => {
				const current = org();
				const created = await client().api.createProject({
					orgId: current.id,
					orgHandler: current.handle,
					projectName: displayName,
					region: client().region,
				});
				projects.set(created.handler, created);
				return toProject(created);
			},
			forLocalEntry: async (workspaceDir) => {
				const entry = localContextEntry(workspaceDir);
				if (!entry) {
					return undefined;
				}
				const current = org();
				if (entry.org !== current.handle) {
					window.showWarningMessage(`The workspace names the organization ${entry.org}; you are signed in to ${current.handle}. The project is created in ${current.handle}.`);
				}
				const found =
					(await listProjects()).find((item) => item.handler === entry.project) ??
					(await client().api.createProject({
						orgId: current.id,
						orgHandler: current.handle,
						projectName: workspaceProjectDisplayName(workspaceDir, entry.project),
						projectHandler: entry.project,
						region: client().region,
					}));
				projects.set(found.handler, found);
				legacyContextFiles.unlink([workspaceDir], entry);
				legacyContextFiles.link(workspaceDir, { org: current.handle, project: found.handler });
				return toProject(found);
			},
		},
		integrations: {
			list: async (projectHandle) => (await listComponents(projectHandle)).map((item) => toComponent(item, projectHandle)),
			find: async (ref, projectHandle) => toComponent(await component(ref, projectHandle), projectHandle),
			repository: async (ref, projectHandle) => {
				const repository = toRepository(await component(ref, projectHandle));
				if (!repository) {
					throw new NotFoundError(`The integration ${ref} has no repository.`);
				}
				return repository;
			},
			delete: async (ref, projectHandle) => {
				const target = await component(ref, projectHandle);
				const devantProject = await project(projectHandle);
				const current = org();
				await client().api.deleteComponent({
					orgId: current.id,
					orgHandler: current.handle,
					projectId: devantProject.id,
					componentId: target.metadata.id,
					componentName: target.metadata.name,
				});
				components.set(
					projectHandle,
					(components.get(projectHandle) ?? []).filter((item) => item !== target),
				);
			},
		},
		links: {
			console: (link = {}) => {
				const base = client().deployment().consoleUrl.replace(/\/+$/, "");
				const orgHandle = link.orgHandle ?? deps.org()?.handle;
				if (!orgHandle) {
					return base;
				}
				const orgUrl = `${base}/organizations/${encodeURIComponent(orgHandle)}`;
				if (link.section) {
					return `${orgUrl}/${link.section.split("/").filter(Boolean).map(encodeURIComponent).join("/")}`;
				}
				if (!link.project) {
					return orgUrl;
				}
				const projectUrl = `${orgUrl}/projects/${encodeURIComponent(link.project)}`;
				if (!link.integration) {
					return `${projectUrl}/home`;
				}
				const handler = components.get(link.project)?.find((item) => item.metadata.name === link.integration)?.metadata.handler ?? link.integration;
				return `${projectUrl}/components/${encodeURIComponent(handler)}/${encodeURIComponent(link.page ?? "overview")}`;
			},
		},
		contextFiles: legacyContextFiles,
		sourceControl: devantSourceControl(client, org),
		creation: {
			submit: (request) =>
				submitDevantIntegrations(
					{
						client,
						org,
						project,
						remember: (projectHandle, created) => components.set(projectHandle, [created, ...(components.get(projectHandle) ?? [])]),
					},
					request,
				),
		},
		handleUri: (uri) => {
			// While Devant is in use every GitHub return is its own; the marker may not survive the console's relay.
			if (uri.path !== GITHUB_CALLBACK_PATH) {
				return false;
			}
			Promise.resolve()
				.then(() => completeGitHubCallback(client(), uri.query, org()))
				.catch((error) => {
					ext.logError("Could not connect GitHub to Devant", error as Error);
					void window.showErrorMessage(`Could not connect GitHub to ${DEVANT_LABEL}: ${error instanceof Error ? error.message : String(error)}`);
				});
			return true;
		},
		workspaceOrganization: (workspaceDir) => localContextEntry(workspaceDir)?.org,
		organizations: async () => (await client().organizations()).map(({ id, uuid, handle, name }) => ({ id, uuid, handle, name })),
		pickOrganization: async () => {
			const current = deps.org();
			const organizations = await client().organizations();
			const picked = await window.showQuickPick(
				organizations.map((item) => ({ label: item.name, description: item.handle === current?.handle ? "Current" : item.handle, handle: item.handle })),
				{ title: "Switch Organization", placeHolder: "Select the organization to work in", ignoreFocusOut: true },
			);
			if (!picked || picked.handle === current?.handle) {
				return false;
			}
			projects.clear();
			components.clear();
			await client().selectOrganization(picked.handle);
			return true;
		},
		changeOrganization: async (wanted) => {
			const target = (await client().organizations()).find((item) => item.id === wanted || item.handle === wanted || item.uuid === wanted);
			if (!target) {
				throw new NotFoundError(`You do not belong to an organization ${wanted}.`);
			}
			projects.clear();
			components.clear();
			await client().selectOrganization(target.handle);
		},
	};
}

/** The create form's repository questions, answered by Devant's own API as the 5.1 editor did. */
function devantSourceControl(client: () => DevantClient, org: () => Organization): CloudBackend["sourceControl"] {
	return {
		triggerGithubAuthFlow: () => authorizeGitHub(client(), org()),
		triggerGithubInstallFlow: () => installGitHubApp(client(), org()),
		getBranches: (params) => client().api.getRepoBranches({ ...params, orgId: params.orgId || org().id, credRef: params.credRef ?? "" }),
		getAuthorizedGitOrgs: (params) => client().api.getAuthorizedGitOrgs({ ...params, orgId: params.orgId || org().id, credRef: params.credential ?? "" }),
		getCredentials: (params) => client().api.getCredentials({ ...params, orgId: params.orgId || org().id, orgUuid: params.orgUuid || org().uuid || "" }),
		getCredentialDetails: (params) => client().api.getCredentialDetails({ ...params, orgId: params.orgId || org().id, orgUuid: params.orgUuid || org().uuid || "" }),
		isRepoAuthorized: (params) => client().api.isRepoAuthorized({ ...params, orgId: params.orgId || org().id, credRef: params.credRef ?? "" }),
		getGitRepoMetadata: async (params) => {
			const { metadata } = await client().api.getGitRepoMetadata({ ...params, orgId: params.orgId || org().id, secretRef: params.secretRef ?? "" });
			// Devant reads the path whole, so its answer is never cut short.
			return {
				metadata: {
					...metadata,
					isTruncated: false,
					hasBallerinaToml: metadata.hasBallerinaTomlInPath,
					hasPomXml: metadata.hasPomXmlInPath,
					hasDockerfile: metadata.hasDockerfileInPath,
				},
			};
		},
	};
}
