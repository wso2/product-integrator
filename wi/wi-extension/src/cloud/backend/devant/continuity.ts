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

import { type Disposable, type ExtensionContext, commands, window, workspace } from "vscode";
import { WICommandIds } from "@wso2/wso2-platform-core";
import { ext } from "../../../extensionVariables";
import { contextStore } from "../../stores/context-store";
import { ENABLE_DEVANT_SETTING, rememberDevantUser } from "./detection";
import { OrganizationFollower } from "./follow-organization";
import { DEVANT_LABEL, DEVANT_PLATFORM } from "./label";

/** The create command under Devant's own name, which the command palette lists while Devant is in use. */
const CREATE_COMMAND = "wso2.integrator.devant.integration.create";

export function devantNamedCommands(): Disposable {
	return commands.registerCommand(CREATE_COMMAND, (params?: unknown) => commands.executeCommand(WICommandIds.CreateNewComponent, params));
}

/** Set once a Devant user who upgraded was told to sign in again. */
const SIGN_IN_AGAIN_KEY = "wso2-integrator.devant.signInAgainAsked";

/** Tells someone who used Devant with 5.1, once, to sign in again: that version's session is the Choreo CLI's, which is not read. */
export function askToSignInAgain(context: ExtensionContext): void {
	if (ext.backend?.platform !== DEVANT_PLATFORM || ext.authProvider?.isLoggedIn || context.globalState.get<boolean>(SIGN_IN_AGAIN_KEY)) {
		return;
	}
	void context.globalState.update(SIGN_IN_AGAIN_KEY, true);
	void window
		.showInformationMessage(`Sign in to ${DEVANT_LABEL} again to continue with your projects. This version signs you in without the Choreo CLI.`, "Sign In")
		.then((choice) => {
			if (choice) {
				void commands.executeCommand(WICommandIds.SignIn);
			}
		});
}

/**
 * Keeps that the person uses Devant once they are signed in there, so it is offered in their other workspaces too.
 * Not for someone who turned it on in the settings: the setting offers it everywhere, and turns it off again.
 */
export function rememberDevantSignIn(context: ExtensionContext): Disposable {
	const check = () => {
		const turnedOn = workspace.getConfiguration().get<boolean>(ENABLE_DEVANT_SETTING) === true;
		if (!turnedOn && ext.backend?.platform === DEVANT_PLATFORM && ext.authProvider?.isLoggedIn) {
			void rememberDevantUser(context.globalState);
		}
	};
	check();
	const stop = ext.authProvider?.subscribe(check);
	return { dispose: () => stop?.() };
}

/** Moves the session, without the browser, to the organization the workspace is linked to, as {@link OrganizationFollower} decides. */
export function followWorkspaceOrganization(): Disposable {
	const follower = new OrganizationFollower();
	const check = () => {
		const { state } = contextStore.getState();
		const target = ext.backend?.switchesOrganizationInEditor
			? follower.next(ext.authProvider?.session?.org.handle, { loading: state.loading, items: Object.values(state.items) })
			: undefined;
		if (!target) {
			return;
		}
		ext.backend
			.changeOrganization(target)
			.then(() => ext.authProvider?.initAuth())
			.then(() => {
				void window.showInformationMessage(`Switched to the organization ${ext.authProvider?.org?.name ?? target}, which this workspace is linked to.`);
			})
			.catch((error) => ext.log(`Not following the workspace's organization ${target}: ${error instanceof Error ? error.message : String(error)}`));
	};
	// The session is watched too, so a move made before the workspace is read is seen.
	const stopStore = contextStore.subscribe(check);
	const stopAuth = ext.authProvider?.subscribe(check);
	return {
		dispose: () => {
			stopStore();
			stopAuth?.();
		},
	};
}
