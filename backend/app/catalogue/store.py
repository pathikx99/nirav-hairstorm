"""In-Memory JSON Catalogue Store — eliminates runtime SQLite dependency.

Loads manufacturer profiles, product lines, products, shades, UHCR mappings,
developers, and technical product rules directly from ``data/manufacturers/*/*.json``
at application startup and serves them directly in memory.
"""

from __future__ import annotations

import datetime
import json
import uuid
from dataclasses import dataclass, field
from decimal import Decimal
from pathlib import Path
from typing import Any

from backend.app.manufacturers.enums import (
    CatalogueStatusEnum,
    ConcentrationTypeEnum,
    ManufacturerStatusEnum,
    MappingMethodEnum,
    ProductTypeEnum,
    ServiceTypeEnum,
    VerificationStatusEnum,
)


def _det_uuid(kind: str, key: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"nirav-hairstorm:{kind}:{key}")


def _now() -> datetime.datetime:
    return datetime.datetime.now(datetime.UTC)


@dataclass
class ManufacturerRecord:
    id: uuid.UUID
    name: str
    slug: str
    country_of_origin: str | None
    supported_markets: dict[str, Any]
    website: str | None
    status: str
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class CatalogueVersionRecord:
    id: uuid.UUID
    manufacturer_id: uuid.UUID
    market: str
    version: str
    status: str
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class ProductLineRecord:
    id: uuid.UUID
    manufacturer_id: uuid.UUID
    name: str
    service_type: str
    market: str
    status: str
    catalogue_version_id: uuid.UUID | None
    manufacturer: ManufacturerRecord | None = None
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class ManufacturerProductRecord:
    id: uuid.UUID
    product_line_id: uuid.UUID
    product_name: str
    product_code: str | None
    product_type: str
    market: str
    active_status: bool
    source_document_id: uuid.UUID | None
    verification_status: str
    product_line: ProductLineRecord | None = None
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class ShadeMappingRecord:
    id: uuid.UUID
    manufacturer_shade_id: uuid.UUID
    uhcr_level: int
    primary_tone: str
    secondary_tone: str | None
    tone_intensity: str
    colour_family: str | None
    mapping_method: str
    mapping_confidence: Decimal | None
    verification_status: str
    evidence_reference: uuid.UUID | None
    reviewer_id: uuid.UUID | None = None
    verified_at: datetime.datetime | None = None
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class ManufacturerShadeRecord:
    id: uuid.UUID
    product_id: uuid.UUID
    shade_code: str
    shade_name: str | None
    manufacturer_depth: str | None
    manufacturer_tone_code: str | None
    manufacturer_family: str | None
    original_description: str | None
    market: str
    active_status: bool
    catalogue_version_id: uuid.UUID
    source_document_id: uuid.UUID | None
    verification_status: str
    product: ManufacturerProductRecord | None = None
    catalogue_version: CatalogueVersionRecord | None = None
    shade_mappings: list[ShadeMappingRecord] = field(default_factory=list)
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class DeveloperRecord:
    id: uuid.UUID
    manufacturer_id: uuid.UUID
    product_id: uuid.UUID | None
    product_name: str
    concentration_percent: Decimal
    concentration_type: str
    intended_use: dict[str, Any] | None
    market: str
    source_document_id: uuid.UUID | None
    verification_status: str
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


@dataclass
class ProductRuleRecord:
    id: uuid.UUID
    product_id: uuid.UUID
    market: str
    service_type: str
    rule_type: str
    conditions: dict[str, Any]
    actions: dict[str, Any]
    priority: int
    source_document_id: uuid.UUID | None
    source_section: str | None
    effective_from: datetime.date | None = None
    effective_until: datetime.date | None = None
    verification_status: str = VerificationStatusEnum.VERIFIED.value
    rule_version: str = "1.0"
    created_at: datetime.datetime = field(default_factory=_now)
    updated_at: datetime.datetime = field(default_factory=_now)


class JsonCatalogueStore:
    """In-memory catalogue store loaded exclusively from JSON files."""

    _instance: JsonCatalogueStore | None = None

    def __init__(self, data_root: Path | None = None) -> None:
        self.data_root = data_root or (Path(__file__).resolve().parents[3] / "data" / "manufacturers")
        self._loaded = False
        self.manufacturers: dict[uuid.UUID, ManufacturerRecord] = {}
        self.manufacturers_by_slug: dict[str, ManufacturerRecord] = {}
        self.catalogue_versions: dict[uuid.UUID, CatalogueVersionRecord] = {}
        self.product_lines: dict[uuid.UUID, ProductLineRecord] = {}
        self.products: dict[uuid.UUID, ManufacturerProductRecord] = {}
        self.shades: dict[uuid.UUID, ManufacturerShadeRecord] = {}
        self.shade_mappings_by_shade: dict[uuid.UUID, ShadeMappingRecord] = {}
        self.developers: list[DeveloperRecord] = []
        self.product_rules: list[ProductRuleRecord] = []

    @classmethod
    def get(cls) -> JsonCatalogueStore:
        if cls._instance is None:
            cls._instance = cls()
        cls._instance.ensure_loaded()
        return cls._instance

    @classmethod
    def reset(cls) -> None:
        cls._instance = None

    def ensure_loaded(self) -> None:
        if not self._loaded:
            self.load_all()

    def load_all(self) -> None:
        self.manufacturers.clear()
        self.manufacturers_by_slug.clear()
        self.catalogue_versions.clear()
        self.product_lines.clear()
        self.products.clear()
        self.shades.clear()
        self.shade_mappings_by_shade.clear()
        self.developers.clear()
        self.product_rules.clear()

        if self.data_root.exists():
            # Load Wella first (has sub-products & Blondor lighteners), then L'Oréal, then generic packages
            wella_dir = self.data_root / "wella"
            if wella_dir.exists():
                self._load_wella_package(wella_dir)
            loreal_dir = self.data_root / "loreal"
            if loreal_dir.exists():
                self._load_loreal_package(loreal_dir)

            ordered_dirs = [
                "schwarzkopf",
                "alfaparf",
                "proads",
                "keune",
                "goldwell",
                "matrix",
                "wella_illumina",
                "wella_pure_perfection",
            ]
            seen = {"wella", "loreal"}
            for name in ordered_dirs:
                sub = self.data_root / name
                if sub.exists() and sub.is_dir():
                    seen.add(name)
                    self._load_generic_directory(sub)

            # Pick up any extra directories under data/manufacturers automatically
            for sub in sorted(self.data_root.iterdir()):
                if sub.is_dir() and sub.name not in seen and list(sub.glob("*_profile.json")):
                    self._load_generic_directory(sub)

        self._loaded = True

    def _get_or_create_manufacturer(self, m_info: dict[str, Any], market: str) -> ManufacturerRecord:
        slug = m_info["slug"]
        if slug in self.manufacturers_by_slug:
            return self.manufacturers_by_slug[slug]
        m = ManufacturerRecord(
            id=_det_uuid("mfg", slug),
            name=m_info["name"],
            slug=slug,
            country_of_origin=m_info.get("country_of_origin"),
            supported_markets=m_info.get("supported_markets", {market: True}),
            website=m_info.get("website"),
            status=ManufacturerStatusEnum(m_info.get("status", "ACTIVE")).value,
        )
        self.manufacturers[m.id] = m
        self.manufacturers_by_slug[slug] = m
        return m

    def _get_or_create_catalogue_version(
        self, mfg_id: uuid.UUID, market: str, version: str, status_val: str
    ) -> CatalogueVersionRecord:
        cid = _det_uuid("catver", f"{mfg_id}:{market}:{version}")
        if cid in self.catalogue_versions:
            return self.catalogue_versions[cid]
        cv = CatalogueVersionRecord(
            id=cid,
            manufacturer_id=mfg_id,
            market=market,
            version=version,
            status=CatalogueStatusEnum(status_val).value,
        )
        self.catalogue_versions[cid] = cv
        return cv

    def _get_or_create_product_line(
        self,
        mfg: ManufacturerRecord,
        name: str,
        service_type: str,
        market: str,
        cat_ver: CatalogueVersionRecord,
    ) -> ProductLineRecord:
        pid = _det_uuid("pline", f"{mfg.id}:{market}:{name}:{cat_ver.id}")
        if pid in self.product_lines:
            return self.product_lines[pid]
        pl = ProductLineRecord(
            id=pid,
            manufacturer_id=mfg.id,
            name=name,
            service_type=ServiceTypeEnum(service_type).value,
            market=market,
            status=ManufacturerStatusEnum.ACTIVE.value,
            catalogue_version_id=cat_ver.id,
            manufacturer=mfg,
        )
        self.product_lines[pid] = pl
        return pl

    def _get_or_create_product(
        self,
        pline: ProductLineRecord,
        name: str,
        code: str,
        product_type: str,
        market: str,
        source_doc_id: uuid.UUID | None,
    ) -> ManufacturerProductRecord:
        pid = _det_uuid("prod", f"{pline.id}:{code}:{market}")
        if pid in self.products:
            return self.products[pid]
        prod = ManufacturerProductRecord(
            id=pid,
            product_line_id=pline.id,
            product_name=name,
            product_code=code,
            product_type=ProductTypeEnum(product_type).value,
            market=market,
            active_status=True,
            source_document_id=source_doc_id,
            verification_status=VerificationStatusEnum.VERIFIED.value,
            product_line=pline,
        )
        self.products[pid] = prod
        return prod

    def _add_shade_and_mapping(
        self,
        prod: ManufacturerProductRecord,
        s_info: dict[str, Any],
        market: str,
        cat_ver: CatalogueVersionRecord,
        doc_id: uuid.UUID | None,
    ) -> None:
        code = s_info["shade_code"]
        sid = _det_uuid("shade", f"{prod.id}:{code}:{market}:{cat_ver.id}")
        if sid in self.shades:
            return
        shade = ManufacturerShadeRecord(
            id=sid,
            product_id=prod.id,
            shade_code=code,
            shade_name=s_info.get("shade_name"),
            manufacturer_depth=s_info.get("manufacturer_depth"),
            manufacturer_tone_code=s_info.get("manufacturer_tone_code"),
            manufacturer_family=s_info.get("manufacturer_family"),
            original_description=s_info.get("original_description"),
            market=market,
            active_status=s_info.get("active_status", True),
            catalogue_version_id=cat_ver.id,
            source_document_id=doc_id,
            verification_status=VerificationStatusEnum(
                s_info.get("verification_status", "VERIFIED")
            ).value,
            product=prod,
            catalogue_version=cat_ver,
        )
        m_data = s_info.get("uhcr_mapping")
        if m_data:
            mapping = ShadeMappingRecord(
                id=_det_uuid("mapping", str(sid)),
                manufacturer_shade_id=sid,
                uhcr_level=m_data["uhcr_level"],
                primary_tone=m_data["primary_tone"],
                secondary_tone=m_data.get("secondary_tone"),
                tone_intensity=m_data.get("tone_intensity", "STANDARD"),
                colour_family=m_data.get("colour_family", "NATURAL"),
                mapping_method=MappingMethodEnum(
                    m_data.get("mapping_method", "MANUFACTURER_DOCUMENT")
                ).value,
                mapping_confidence=Decimal(str(m_data.get("mapping_confidence", "0.95"))),
                verification_status=VerificationStatusEnum(
                    m_data.get("verification_status", "VERIFIED")
                ).value,
                evidence_reference=doc_id,
            )
            shade.shade_mappings.append(mapping)
            self.shade_mappings_by_shade[sid] = mapping
        self.shades[sid] = shade

    def _add_developer(
        self,
        mfg_id: uuid.UUID,
        prod_id: uuid.UUID | None,
        d_info: dict[str, Any],
        market: str,
        doc_id: uuid.UUID | None,
    ) -> None:
        name = d_info["product_name"]
        if any(d.manufacturer_id == mfg_id and d.product_name == name and d.market == market for d in self.developers):
            return
        self.developers.append(
            DeveloperRecord(
                id=_det_uuid("dev", f"{mfg_id}:{market}:{name}"),
                manufacturer_id=mfg_id,
                product_id=prod_id,
                product_name=name,
                concentration_percent=Decimal(str(d_info["concentration_percent"])),
                concentration_type=ConcentrationTypeEnum(
                    d_info.get("concentration_type", "PERCENTAGE")
                ).value,
                intended_use=d_info.get("intended_use"),
                market=market,
                source_document_id=doc_id,
                verification_status=VerificationStatusEnum(
                    d_info.get("verification_status", "VERIFIED")
                ).value,
            )
        )

    def _add_rule(
        self,
        prod_id: uuid.UUID,
        r_info: dict[str, Any],
        market: str,
        doc_id: uuid.UUID | None,
    ) -> None:
        rule_ver = r_info.get("rule_version", "1.0")
        section = r_info.get("source_section")
        rtype = r_info["rule_type"]
        if any(
            r.product_id == prod_id and r.rule_type == rtype and r.rule_version == rule_ver and r.source_section == section
            for r in self.product_rules
        ):
            return
        self.product_rules.append(
            ProductRuleRecord(
                id=_det_uuid("rule", f"{prod_id}:{rtype}:{rule_ver}:{section}:{len(self.product_rules)}"),
                product_id=prod_id,
                market=market,
                service_type=r_info.get("service_type", "PERMANENT_COLOUR"),
                rule_type=rtype,
                conditions=r_info.get("conditions", {}),
                actions=r_info.get("actions", {}),
                priority=r_info.get("priority", 0),
                source_document_id=doc_id,
                source_section=section,
                verification_status=VerificationStatusEnum(
                    r_info.get("verification_status", "VERIFIED")
                ).value,
                rule_version=rule_ver,
            )
        )

    def _load_wella_package(self, dir_path: Path) -> None:
        profile_data = json.loads((dir_path / "wella_profile.json").read_text(encoding="utf-8"))
        market = profile_data.get("catalogue_version", {}).get("market", "IN")
        mfg = self._get_or_create_manufacturer(profile_data["manufacturer"], market)
        cat_info = profile_data["catalogue_version"]
        cat_ver = self._get_or_create_catalogue_version(
            mfg.id, market, cat_info["version"], cat_info.get("status", "PUBLISHED")
        )
        doc_map = {
            s["key"]: _det_uuid("doc", f"{mfg.id}:{s['title']}:{s.get('document_version', '1.0')}")
            for s in profile_data.get("source_documents", [])
        }
        kp_doc = doc_map.get("kp_usage_guidelines")

        kp_line = self._get_or_create_product_line(mfg, "Koleston Perfect ME+", "PERMANENT_COLOUR", market, cat_ver)
        blondor_line = self._get_or_create_product_line(mfg, "Blondor", "LIGHTENER", market, cat_ver)
        self._get_or_create_product_line(mfg, "Welloxon Perfect", "OTHER", market, cat_ver)

        kp_products: dict[str, ManufacturerProductRecord] = {}
        for sub_name, code in [
            ("Pure Naturals", "KP-PN"),
            ("Rich Naturals", "KP-RN"),
            ("Vibrant Reds", "KP-VR"),
            ("Deep Browns", "KP-DB"),
            ("Special Blonde", "KP-SB"),
            ("Special Mix", "KP-SM"),
        ]:
            kp_products[sub_name] = self._get_or_create_product(
                kp_line, f"Koleston Perfect {sub_name}", code, "COLOUR", market, kp_doc
            )
        kp_main = self._get_or_create_product(
            kp_line, "Koleston Perfect ME+ Permanent Creme Haircolor", "KP-MAIN", "COLOUR", market, kp_doc
        )

        for d_info in json.loads((dir_path / "developers.json").read_text(encoding="utf-8")):
            self._add_developer(mfg.id, None, d_info, market, doc_map.get(d_info.get("source_doc_key", "kp_usage_guidelines"), kp_doc))

        blondor_products: dict[str, ManufacturerProductRecord] = {}
        for bp in json.loads((dir_path / "blondor_products.json").read_text(encoding="utf-8")):
            b_prod = self._get_or_create_product(
                blondor_line, bp["product_name"], bp["product_code"], "LIGHTENER", market, doc_map.get(bp.get("source_doc_key", "blondor_technical_folder"), kp_doc)
            )
            blondor_products[bp["product_code"]] = b_prod

        for s_info in json.loads((dir_path / "koleston_perfect_shades.json").read_text(encoding="utf-8")):
            target_prod = kp_products.get(s_info["manufacturer_family"], kp_main)
            self._add_shade_and_mapping(target_prod, s_info, market, cat_ver, kp_doc)

        for r_info in json.loads((dir_path / "product_rules.json").read_text(encoding="utf-8")):
            p_fam = r_info.get("product_family", "")
            if "Special Blonde" in p_fam:
                p_target = kp_products.get("Special Blonde", kp_main)
            elif "Special Mix" in p_fam:
                p_target = kp_products.get("Special Mix", kp_main)
            elif "Blondor Base Breakers" in p_fam:
                p_target = blondor_products.get("BLONDOR-BB", blondor_products.get("BLONDOR-MBP", kp_main))
            elif "Magma" in p_fam:
                p_target = blondor_products.get("BLONDOR-MAGMA", blondor_products.get("BLONDOR-MBP", kp_main))
            elif "Freelights" in p_fam:
                p_target = blondor_products.get("BLONDOR-FL-POWDER", blondor_products.get("BLONDOR-MBP", kp_main))
            elif "Blondor" in p_fam:
                p_target = blondor_products.get("BLONDOR-MBP", kp_main)
            else:
                p_target = kp_main
            self._add_rule(p_target.id, r_info, market, doc_map.get(r_info.get("source_doc_key", "kp_usage_guidelines"), kp_doc))

    def _load_loreal_package(self, dir_path: Path) -> None:
        profile_data = json.loads((dir_path / "loreal_profile.json").read_text(encoding="utf-8"))
        market = profile_data.get("catalogue_version", {}).get("market", "IN")
        mfg = self._get_or_create_manufacturer(profile_data["manufacturer"], market)
        cat_info = profile_data["catalogue_version"]
        cat_ver = self._get_or_create_catalogue_version(
            mfg.id, market, cat_info["version"], cat_info.get("status", "PUBLISHED")
        )
        doc_map = {
            s["key"]: _det_uuid("doc", f"{mfg.id}:{s['title']}:{s.get('document_version', '1.0')}")
            for s in profile_data.get("source_documents", [])
        }
        primary_doc = next(iter(doc_map.values()), None)
        pline = self._get_or_create_product_line(mfg, "Majirel", "PERMANENT_COLOUR", market, cat_ver)
        prod = self._get_or_create_product(
            pline, "Majirel Permanent Creme Hair Colour", "LP-MAJIREL", "COLOUR", market, primary_doc
        )
        for d_info in json.loads((dir_path / "developers.json").read_text(encoding="utf-8")):
            self._add_developer(mfg.id, prod.id, d_info, market, primary_doc)
        for s_info in json.loads((dir_path / "majirel_shades.json").read_text(encoding="utf-8")):
            self._add_shade_and_mapping(prod, s_info, market, cat_ver, primary_doc)
        for r_info in json.loads((dir_path / "product_rules.json").read_text(encoding="utf-8")):
            self._add_rule(prod.id, r_info, market, primary_doc)

    def _load_generic_directory(self, dir_path: Path) -> None:
        profile_files = list(dir_path.glob("*_profile.json"))
        if not profile_files:
            return
        profile_data = json.loads(profile_files[0].read_text(encoding="utf-8"))
        cat_info = profile_data.get("catalogue_version", {})
        market = cat_info.get("market", "IN")
        mfg = self._get_or_create_manufacturer(profile_data["manufacturer"], market)
        cat_ver = self._get_or_create_catalogue_version(
            mfg.id, market, cat_info.get("version", "1.0"), cat_info.get("status", "PUBLISHED")
        )
        doc_map = {
            s["key"]: _det_uuid("doc", f"{mfg.id}:{s['title']}:{s.get('document_version', '1.0')}")
            for s in profile_data.get("source_documents", [])
        }
        primary_doc = next(iter(doc_map.values()), None)

        shade_files = list(dir_path.glob("*_shades.json")) or list(dir_path.glob("*_products.json"))
        all_shades: list[dict[str, Any]] = []
        for sf in shade_files:
            content = json.loads(sf.read_text(encoding="utf-8"))
            if isinstance(content, list):
                all_shades.extend(content)
            elif isinstance(content, dict) and "shades" in content:
                all_shades.extend(content["shades"])

        pline_cfg = profile_data.get("product_line", {})
        line_name = pline_cfg.get("name") or f"{mfg.name} Colour"
        pline = self._get_or_create_product_line(
            mfg, line_name, pline_cfg.get("service_type", "PERMANENT_COLOUR"), market, cat_ver
        )
        prod_cfg = profile_data.get("product", {})
        prod_name = prod_cfg.get("name", f"{line_name} Crème")
        prod_code = prod_cfg.get("code", f"{mfg.slug.upper()}-{line_name.upper().replace(' ', '-')}")
        prod = self._get_or_create_product(pline, prod_name, prod_code, "COLOUR", market, primary_doc)

        for s_info in all_shades:
            s_doc = doc_map.get(s_info.get("source_doc_key", ""), primary_doc)
            self._add_shade_and_mapping(prod, s_info, market, cat_ver, s_doc)

        dev_file = dir_path / "developers.json"
        if dev_file.exists():
            for d_info in json.loads(dev_file.read_text(encoding="utf-8")):
                self._add_developer(mfg.id, prod.id, d_info, market, doc_map.get(d_info.get("source_doc_key", ""), primary_doc))

        rules_file = dir_path / "product_rules.json"
        if rules_file.exists():
            for r_info in json.loads(rules_file.read_text(encoding="utf-8")):
                self._add_rule(prod.id, r_info, market, doc_map.get(r_info.get("source_doc_key", ""), primary_doc))

    # ── Query methods mirroring SQL queries ──────────────────────────

    def list_manufacturers(self, market: str | None = None) -> list[ManufacturerRecord]:
        items = list(self.manufacturers.values())
        if market:
            m_up = market.upper()
            return [m for m in items if m.supported_markets.get(m_up)]
        return items

    def get_manufacturer(self, manufacturer_id: uuid.UUID) -> ManufacturerRecord | None:
        return self.manufacturers.get(manufacturer_id)

    def add_manufacturer(self, payload: Any) -> ManufacturerRecord:
        m = ManufacturerRecord(
            id=uuid.uuid4(),
            name=payload.name,
            slug=payload.slug,
            country_of_origin=payload.country_of_origin,
            supported_markets=payload.supported_markets,
            website=payload.website,
            status=payload.status.value,
        )
        self.manufacturers[m.id] = m
        self.manufacturers_by_slug[m.slug] = m
        return m

    def list_product_lines(
        self, manufacturer_id: uuid.UUID, market: str | None = None
    ) -> list[ProductLineRecord]:
        m_up = market.upper() if market else None
        return [
            pl
            for pl in self.product_lines.values()
            if pl.manufacturer_id == manufacturer_id and (m_up is None or pl.market.upper() == m_up)
        ]

    def list_manufacturer_products(self, manufacturer_id: uuid.UUID) -> list[ManufacturerProductRecord]:
        line_ids = {pl.id for pl in self.product_lines.values() if pl.manufacturer_id == manufacturer_id}
        return [p for p in self.products.values() if p.product_line_id in line_ids]

    def list_shades(
        self,
        product_id: uuid.UUID | None = None,
        market: str | None = None,
        shade_code: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[ManufacturerShadeRecord]:
        items = [
            s
            for s in self.shades.values()
            if (product_id is None or s.product_id == product_id)
            and (market is None or s.market == market)
            and (shade_code is None or s.shade_code == shade_code)
        ]
        return items[offset : offset + limit]

    def get_shade(self, shade_id: uuid.UUID) -> ManufacturerShadeRecord | None:
        return self.shades.get(shade_id)

    def get_shade_mapping(self, shade_id: uuid.UUID) -> ShadeMappingRecord | None:
        return self.shade_mappings_by_shade.get(shade_id)

    def list_developers(
        self, manufacturer_id: uuid.UUID | None = None, market: str | None = None
    ) -> list[DeveloperRecord]:
        return [
            d
            for d in self.developers
            if (manufacturer_id is None or d.manufacturer_id == manufacturer_id)
            and (market is None or d.market == market)
        ]

    def list_product_rules(
        self,
        product_id: uuid.UUID | None = None,
        rule_type: str | None = None,
        market: str | None = None,
    ) -> list[ProductRuleRecord]:
        return [
            r
            for r in self.product_rules
            if (product_id is None or r.product_id == product_id)
            and (rule_type is None or r.rule_type == rule_type)
            and (market is None or r.market == market)
        ]

    def get_catalogue_version(self, manufacturer_id: uuid.UUID, market: str) -> CatalogueVersionRecord | None:
        m_up = market.upper()
        for cv in self.catalogue_versions.values():
            if cv.manufacturer_id == manufacturer_id and cv.market.upper() == m_up and cv.status == CatalogueStatusEnum.PUBLISHED.value:
                return cv
        for cv in self.catalogue_versions.values():
            if cv.manufacturer_id == manufacturer_id and cv.market.upper() == m_up:
                return cv
        return None

    def get_manufacturer_shades(self, manufacturer_id: uuid.UUID, market: str) -> list[ManufacturerShadeRecord]:
        m_up = market.upper()
        prod_ids = {p.id for p in self.list_manufacturer_products(manufacturer_id)}
        return [
            s
            for s in self.shades.values()
            if s.product_id in prod_ids
            and s.market.upper() == m_up
            and s.active_status
            and s.verification_status == VerificationStatusEnum.VERIFIED.value
        ]

    def get_manufacturer_rules(self, manufacturer_id: uuid.UUID, market: str) -> list[ProductRuleRecord]:
        m_up = market.upper()
        prod_ids = {p.id for p in self.list_manufacturer_products(manufacturer_id)}
        return [
            r
            for r in self.product_rules
            if r.product_id in prod_ids
            and r.market.upper() == m_up
            and r.verification_status == VerificationStatusEnum.VERIFIED.value
        ]


def get_json_store() -> JsonCatalogueStore:
    return JsonCatalogueStore.get()
