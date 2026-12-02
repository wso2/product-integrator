#!/usr/bin/env bash
# Writes the update-manifest config for one product: ci/build/update-manifest.config.json with only
# the components that product ships. A component's optional "products" list names the products
# (product flavors) that bundle it; without one it belongs to every product.
#
# The update server offers every component a document lists to each client that does not report
# having it, so a component a product does not bundle must stay out of its documents, and out of
# its release assets (the release fetches the same component set). Agent Builder leaves the MI and
# SI extensions out of its app (ci/build/update-product.sh), so the config marks both integrator-only.
#
# Usage: ci/build/select-update-components.sh <product flavor> <output file> [config]
set -euo pipefail

FLAVOR="${1:?usage: select-update-components.sh <product flavor> <output file> [config]}"
OUT="${2:?usage: select-update-components.sh <product flavor> <output file> [config]}"
CONFIG="${3:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/update-manifest.config.json}"

jq --arg p "${FLAVOR}" '.components |= map(select((.products // [$p]) | index($p)))' "${CONFIG}" > "${OUT}"
echo "update components for ${FLAVOR}: $(jq -r '[.components[].id] | join(", ")' "${OUT}")"
dropped=$(jq -r --arg p "${FLAVOR}" '[.components[] | select(((.products // [$p]) | index($p)) | not) | .id] | join(", ")' "${CONFIG}")
echo "not shipped by ${FLAVOR}: ${dropped:-none}"
