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

import { existsSync } from "fs";
import { join } from "path";

const CONFIG_DIRS = [".wso2", ".choreo"];

/**
 * The folder an integration's component.yaml is kept in: the one that has the file, `.wso2` first. Without the file,
 * the folder 5.1 would write it to: `.wso2`, or `.choreo` where only that exists.
 */
export function configDirOf(componentDir: string): string {
	return (
		CONFIG_DIRS.find((dir) => existsSync(join(componentDir, dir, "component.yaml"))) ??
		CONFIG_DIRS.find((dir) => existsSync(join(componentDir, dir))) ??
		".wso2"
	);
}
