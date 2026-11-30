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

import { CONTEXT_FILE_DIR, CONTEXT_FILE_NAME, RESOURCE_NAME, buildConsoleUrl } from "@wso2/wso2-cloud-client";
import type { CloudClient } from "@wso2/wso2-cloud-client";
import { toProjectName } from "../cmds/cmd-utils";
import { findContextFile, linkContext, readContextFile, unlinkContext } from "../context-file";
import { confirmReplacingEarlierLinks } from "../context-link";
import type { CloudBackend, CloudCreation, CloudSourceControl } from "./port";

import { CHOREO_CLOUD_PLATFORM } from "@wso2/wso2-cloud-client/vscode";

/** Choreo Cloud's name in the platform switch, as the cloud client registers it. */
export { CHOREO_CLOUD_PLATFORM };

/** The product name messages and pages use for Choreo Cloud. */
export const CHOREO_CLOUD_LABEL = "Choreo Cloud";

export interface ChoreoCloudBackendDeps {
	/** The API client of the region in use; read on every call, since the region can change. */
	cloud(): CloudClient;
	/** The console of the region in use. */
	consoleUrl(): string;
	/** The organization signed in to. */
	orgHandle(): string | undefined;
	sourceControl: CloudSourceControl;
	submit: CloudCreation["submit"];
	projectForLocalEntry: CloudBackend["projects"]["forLocalEntry"];
	/** Signs in again to pick the organization: a session is for one organization. */
	reselectOrganization(): Promise<void>;
}

/** Choreo Cloud behind the port: each call is the API client's own. */
export function choreoCloudBackend(deps: ChoreoCloudBackendDeps): CloudBackend {
	return {
		platform: CHOREO_CLOUD_PLATFORM,
		label: CHOREO_CLOUD_LABEL,
		cacheNamespace: "",
		// The GitHub App reads GitHub repositories; other providers are not yet connected from here.
		gitProviders: ["github"],
		projects: {
			list: () => deps.cloud().projects.list(),
			create: async (displayName) => {
				const cloud = deps.cloud();
				let name = toProjectName(displayName);
				try {
					const availability = await cloud.projects.checkHandler(name);
					if (!availability.handlerUnique && availability.alternateHandlerCandidate) {
						name = availability.alternateHandlerCandidate;
					}
				} catch {
					// The check is advisory; the create answers 409 when the name is taken.
				}
				if (!RESOURCE_NAME.test(name)) {
					throw new Error(`${name} is not a name the platform accepts.`);
				}
				return cloud.projects.create({ name, displayName });
			},
			forLocalEntry: deps.projectForLocalEntry,
		},
		integrations: {
			list: (projectId) => deps.cloud().components.list(projectId),
			find: (ref, projectId) => deps.cloud().components.find(ref, projectId),
			repository: (integrationId, projectId) => deps.cloud().components.repository(integrationId, projectId),
			delete: (integrationId, projectId) => deps.cloud().components.delete(integrationId, projectId),
		},
		links: {
			console: (link) => buildConsoleUrl(deps.consoleUrl(), { orgHandle: deps.orgHandle(), ...link }),
		},
		contextFiles: {
			pattern: `**/${CONTEXT_FILE_DIR}/${CONTEXT_FILE_NAME}`,
			find: findContextFile,
			read: readContextFile,
			confirmLink: (gitRoot) => confirmReplacingEarlierLinks(gitRoot, CHOREO_CLOUD_LABEL),
			link: linkContext,
			unlink: unlinkContext,
		},
		sourceControl: deps.sourceControl,
		creation: { submit: deps.submit },
		changeOrganization: () => deps.reselectOrganization(),
	};
}
