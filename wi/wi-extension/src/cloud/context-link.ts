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

import * as path from "path";
import { window } from "vscode";
import { ext } from "../extensionVariables";
import { contextFilePath, holdsEarlierLinks } from "./context-file";

/** Asks before a link replaces the list an earlier WSO2 Integrator wrote in the repository; true to go on. */
export async function confirmReplacingEarlierLinks(gitRoot: string, label: string): Promise<boolean> {
	if (!holdsEarlierLinks(gitRoot)) {
		return true;
	}
	const file = path.relative(gitRoot, contextFilePath(gitRoot));
	const choice = await window.showWarningMessage(
		`${file} links this repository to projects through an earlier version of WSO2 Integrator. Linking it to a ${label} project replaces those links, and that version will no longer find its projects here.`,
		{ modal: true },
		"Replace Links",
	);
	return choice === "Replace Links";
}

/** Whether the platform in use may link `gitRoot` now: where it has something to ask first, it asks. */
export async function mayLinkContext(gitRoot: string): Promise<boolean> {
	return (await ext.backend.contextFiles.confirmLink?.(gitRoot)) ?? true;
}
