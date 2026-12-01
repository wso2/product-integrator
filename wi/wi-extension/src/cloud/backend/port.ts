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

import type { CloudOrganization, WICloudAPI, WICloudSubmitComponentsReq, WICloudSubmitComponentsResp } from "@wso2/wi-core";
import type { Component, ComponentRepository, ConsoleLink, ContextEntry, Project } from "@wso2/wso2-cloud-client";

/** The projects of the organization signed in to. */
export interface CloudProjects {
	list(): Promise<Project[]>;
	/** Creates a project for the name the person typed, picking a free resource name for it. */
	create(displayName: string): Promise<Project>;
	/**
	 * The project the context file of `workspaceDir` names before it exists (`local: true`): found or created, and the
	 * mark cleared. Undefined when the file names none.
	 */
	forLocalEntry(workspaceDir: string): Promise<Project | undefined>;
}

/** The integrations of a project, addressed by the ids the platform hands out. */
export interface CloudIntegrations {
	list(projectId: string): Promise<Component[]>;
	/** The integration `ref` names, by id or name. */
	find(ref: string, projectId: string): Promise<Component>;
	repository(integrationId: string, projectId: string): Promise<ComponentRepository>;
	delete(integrationId: string, projectId: string): Promise<void>;
}

export interface CloudLinks {
	/** A page of the platform's console; the organization's home when `link` names nothing. */
	console(link?: ConsoleLink): string;
}

/** Which projects a repository belongs to, in the context file the platform's editors read. */
export interface CloudContextFiles {
	/** The glob that finds the platform's context files in a workspace. */
	readonly pattern: string;
	/** The repository's context file, when it has one. */
	find(gitRoot: string): string | undefined;
	read(filePath: string): ContextEntry[];
	/** Asks the person before a link that replaces what another platform's editors wrote there; true to go on. */
	confirmLink?(gitRoot: string): Promise<boolean>;
	/** Adds or updates the project's entry and answers the file written. */
	link(gitRoot: string, entry: ContextEntry): string;
	/** Removes the project's entry from each of the repositories named. */
	unlink(gitRoots: string[], entry: Pick<ContextEntry, "org" | "project">): void;
}

/** What the create form asks about the repository an integration is built from, and how access to it is given. */
export type CloudSourceControl = Pick<
	WICloudAPI,
	| "triggerGithubAuthFlow"
	| "triggerGithubInstallFlow"
	| "getBranches"
	| "getAuthorizedGitOrgs"
	| "getCredentials"
	| "getCredentialDetails"
	| "isRepoAuthorized"
	| "getGitRepoMetadata"
>;

export interface CloudCreation {
	/** Creates the integrations the form was submitted with, or gives an existing one this source. */
	submit(request: WICloudSubmitComponentsReq): Promise<WICloudSubmitComponentsResp>;
}

/** What the editor's cloud features need of the platform in use. */
export interface CloudBackend {
	/** The platform's name in the package's platform switch. */
	readonly platform: string;
	/** The platform as messages and pages name it. */
	readonly label: string;
	/** Put in front of the caches' keys, so platforms with the same organization handles keep apart; "" for Choreo Cloud. */
	readonly cacheNamespace: string;
	/** The git providers an integration can be created from, as `GitProvider` names them. */
	readonly gitProviders: readonly string[];
	/** Whether creating an integration also deploys it. */
	readonly deploysOnCreate?: boolean;
	readonly projects: CloudProjects;
	readonly integrations: CloudIntegrations;
	readonly links: CloudLinks;
	readonly contextFiles: CloudContextFiles;
	readonly sourceControl: CloudSourceControl;
	readonly creation: CloudCreation;
	/** Moves to another of the person's organizations, named by id or handle where the platform moves without asking. */
	changeOrganization(org: string): Promise<void>;
	/** Whether {@link changeOrganization} moves without the browser, so a link to another organization can be followed. */
	readonly switchesOrganizationInEditor?: boolean;
	/** The person's organizations, where the platform knows of more than the one signed in to. */
	organizations?(): Promise<CloudOrganization[]>;
	/** Asks which of the person's organizations to work in, where that needs no new sign-in; answers whether one was picked. */
	pickOrganization?(): Promise<boolean>;
	/** The organization a new workspace was created for, as its file names it, where the platform moves between organizations in the editor. */
	workspaceOrganization?(workspaceDir: string): string | undefined;
	/** Other APIs the platform exports beside the current one, by name, for consumers written against them. */
	readonly platformApis?: Readonly<Record<string, object>>;
	/** Takes a URI handed to the editor that is this platform's own; answers whether it did. */
	handleUri?(uri: { path: string; query: string }): boolean;
}
