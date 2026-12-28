#!/bin/bash
set -e

echo "Starting Nirav Hairstorm entrypoint..."

python -c "
from backend.app.catalogue.store import JsonCatalogueStore
store = JsonCatalogueStore.get()
print(f'JSON in-memory catalogue active: {len(store.manufacturers)} brands, {len(store.shades)} shades.')
"

echo "Starting Nirav Hairstorm Backend API..."
exec "$@"
