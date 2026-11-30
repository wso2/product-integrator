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

import { existsSync, readFileSync, readdirSync } from "fs";
import * as path from "path";
import * as yaml from "js-yaml";
import { readContextDocument } from "@wso2/wso2-cloud-client";
import { WORKSPACE_PLATFORM_KEY } from "../workspace-platform";
import { findLegacyContextFile, isLegacyContext } from "./context-file";

/** Kept once someone is known to use Devant, by 5.1's own data or a sign-in there, so Devant stays offered in every workspace. */
export const KNOWN_DEVANT_USER_KEY = "wso2-integrator.devant.known";
/** The setting that offers Devant to someone the editor has not seen use it. */
export const ENABLE_DEVANT_SETTING = "integrator.advanced.enableDevant";

/** What WSO2 Integrator 5.1 kept in global state, which only a Devant user has. */
const RELEASE_5_1_STORE_KEYS = ["data-cache-zustand-storage-v5", "location-zustand-storage-v5"];

interface Memento {
	get<T>(key: string): T | undefined;
	update(key: string, value: unknown): Thenable<void>;
}

export interface PlatformSigns {
	globalState: Memento;
	workspaceState: Memento;
	/** The roots of the workspace's folders. */
	workspaceRoots: readonly string[];
	/** Whether the person turned Devant on in the settings. */
	devantEnabled: boolean;
}

/** `root` and, inside a repository, the folders above it up to the repository's own. */
function upToRepository(root: string): string[] {
	const dirs = [root];
	for (let dir = root; !existsSync(path.join(dir, ".git")); ) {
		const parent = path.dirname(dir);
		if (parent === dir) {
			return [root];
		}
		dirs.push(parent);
		dir = parent;
	}
	return dirs;
}

/** The repositories directly inside `root`: a project cloned whole keeps each of its repositories in a folder there. */
function repositoriesIn(root: string): string[] {
	try {
		return readdirSync(root, { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
			.map((entry) => path.join(root, entry.name))
			.filter((dir) => existsSync(path.join(dir, ".git")));
	} catch {
		return [];
	}
}

/**
 * The platform each context file of the workspace belongs to: Devant for the 5.1 list, Choreo Cloud for the versioned
 * document. A file that links no project yet says nothing. The workspace's own repository is asked first, then the
 * repositories directly inside it.
 */
function workspacePlatforms(roots: readonly string[]): ("devant" | "choreo-cloud")[] {
	const platforms: ("devant" | "choreo-cloud")[] = [];
	for (const dir of [...roots.flatMap(upToRepository), ...roots.flatMap(repositoriesIn)]) {
		const file = findLegacyContextFile(dir);
		if (!file) {
			continue;
		}
		try {
			const data = yaml.load(readFileSync(file, "utf8"));
			if (isLegacyContext(data)) {
				platforms.push("devant");
			} else if (readContextDocument(data).some((entry) => !entry.local)) {
				platforms.push("choreo-cloud");
			}
		} catch {
			// An unreadable file says nothing.
		}
	}
	return platforms;
}

/** The platform the workspace is linked to: that of the first context file that links a project. */
export function workspacePlatform(roots: readonly string[]): "devant" | "choreo-cloud" | undefined {
	return workspacePlatforms(roots)[0];
}

/**
 * Whether the person is known to use Devant: an editor of 5.1 ran here, or they signed in to Devant with this one.
 * A workspace's file alone does not say so: it may be a repository someone else linked.
 */
export function isKnownDevantUser(signs: PlatformSigns): boolean {
	if (signs.globalState.get<boolean>(KNOWN_DEVANT_USER_KEY)) {
		return true;
	}
	const seen = RELEASE_5_1_STORE_KEYS.some((key) => !!signs.globalState.get(key));
	if (seen) {
		void signs.globalState.update(KNOWN_DEVANT_USER_KEY, true);
	}
	return seen;
}

/** Keeps that the person uses Devant, once they have signed in there. */
export function rememberDevantUser(globalState: Memento): Thenable<void> {
	return globalState.update(KNOWN_DEVANT_USER_KEY, true);
}

/** Whether Devant is offered: to someone known to use it or who turned it on, and in a workspace with a repository linked to it. */
export function isDevantOffered(signs: PlatformSigns): boolean {
	return signs.devantEnabled || isKnownDevantUser(signs) || workspacePlatforms(signs.workspaceRoots).includes("devant");
}

/**
 * The platform to start on, when nothing fixes it: the one switched to in this workspace, else the one the workspace's
 * context file belongs to, else undefined, which leaves it to the one last used and then to Choreo Cloud.
 */
export function startingPlatform(signs: PlatformSigns): string | undefined {
	if (!isDevantOffered(signs)) {
		return undefined;
	}
	return signs.workspaceState.get<string>(WORKSPACE_PLATFORM_KEY) ?? workspacePlatform(signs.workspaceRoots);
}

/**
 * Whether someone who starts signed out of Choreo Cloud belongs on Devant: known to use it, with nothing else to say
 * where they work, neither the workspace nor a platform used with this version.
 */
export function startsOnDevantWhenSignedOut(signs: PlatformSigns, lastUsed: string | undefined): boolean {
	return !lastUsed && startingPlatform(signs) === undefined && isKnownDevantUser(signs);
}
