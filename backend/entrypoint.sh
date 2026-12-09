#!/bin/bash
set -e

echo "Starting Nirav Hairstorm entrypoint..."

python -c "
import asyncio
from backend.app.config import get_settings

settings = get_settings()
if settings.USE_JSON_CATALOGUE:
    from backend.app.catalogue.store import JsonCatalogueStore
    store = JsonCatalogueStore.get()
    print(f'✅ JSON-only in-memory catalogue active: {len(store.manufacturers)} brands, {len(store.shades)} shades. Zero DB setup needed.')
else:
    from backend.app.database.session import async_session_factory
    from backend.app.models.manufacturers import ManufacturerShade
    from backend.app.database.seed import seed_all
    from sqlalchemy import select, func, text

    async def wait_and_seed():
        if 'sqlite' not in settings.async_database_url:
            for i in range(30):
                try:
                    async with async_session_factory() as s:
                        await s.execute(text('SELECT 1'))
                    break
                except Exception:
                    await asyncio.sleep(1)
        async with async_session_factory() as s:
            count = await s.scalar(select(func.count(ManufacturerShade.id)))
            if count == 0:
                await seed_all()
            else:
                print(f'✅ Database already populated ({count} shades).')

    asyncio.run(wait_and_seed())
"

echo "🚀 Starting Nirav Hairstorm Backend API..."
exec "$@"
