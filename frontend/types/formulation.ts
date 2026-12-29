/**
 * Formulation Types
 */

import { HairAssessmentInput, HairRegion } from "./assessment";
import { ToneFamily, ToneIntensity, UniversalLevel } from "./uhcr";

export type ServiceClassification =
  | "DEPOSIT"
  | "DARKENING"
  | "SAME_LEVEL_COLOURING"
  | "LIFTING"
  | "TONING"
  | "NEUTRALISATION"
  | "COLOUR_REMOVAL"
  | "LIGHTENING"
  | "MULTI_STAGE_PROCESS"
  | "UNSUPPORTED"
  | "INSUFFICIENT_INFORMATION";

export type SafetyStatus = "PASS" | "WARNING" | "BLOCKED" | "NEEDS_ASSESSMENT";

export type FormulationResultStatus =
  | "DRAFT"
  | "INSUFFICIENT_INFORMATION"
  | "BLOCKED"
  | "REQUIRES_PROFESSIONAL_REVIEW"
  | "ELIGIBLE_FOR_REVIEW"
  | "APPROVED_BY_COLOURIST"
  | "SUPERSEDED";

export type ProcessMode = "PREFERRED_MANUFACTURER" | "CROSS_BRAND_COMPARISON";

export type MixStrategy = "AUTO" | "SINGLE_TUBE" | "MAX_3_TUBES" | "MULTI_TUBE";

export type ApplicationTechnique =
  | "ALL_OVER"
  | "ROOT_TOUCH_UP"
  | "DUAL_APPLICATION"
  | "SHADOW_ROOT"
  | "COLOR_MELT"
  | "GLOSS_TONING"
  | "BALAYAGE";

export interface TargetColourInput {
  target_colour_id?: string;
  universal_level: UniversalLevel;
  primary_tone: ToneFamily;
  secondary_tone?: ToneFamily | null;
  tone_intensity: ToneIntensity;
  reference_image_id?: string | null;
  notes?: string | null;
}

export interface FormulationEvaluateRequest {
  assessment?: HairAssessmentInput;
  target_colour?: TargetColourInput;
  mode: ProcessMode;
  manufacturer_id?: string | null;
  manufacturer_ids?: string[];
  market: string;
  technique?: ApplicationTechnique | string;
  excluded_shade_codes?: string[];
  excluded_shade_codes_by_brand?: Record<string, string[]>;
  excluded_manufacturer_ids?: string[];
  stage_manufacturer_ids?: Record<number, string>;
  optimize_multi_tube?: boolean;
  mix_strategy?: MixStrategy;
  scale_precision_grams?: number;
}

export interface SafetyCheckResult {
  check_code: string;
  status: SafetyStatus;
  title: string;
  detail: string;
  blocked_reason?: string | null;
  recommendation?: string | null;
}

export interface ProductComponentFormula {
  product_type: string;
  product_id?: string | null;
  product_name: string;
  shade_id?: string | null;
  shade_code?: string | null;
  shade_name?: string | null;
  parts: number;
  weight_grams?: number | null;
  length_cm?: number | null;
  is_pure_natural?: boolean;
  notes?: string | null;
  uhcr_level?: number | null;
  primary_tone?: string | null;
  secondary_tone?: string | null;
  tone_intensity?: string | null;
  component_role?: "BASE" | "TONE" | "CORRECTOR" | "CLEAR" | "FILLER" | "LIGHTENER" | "CHELATING" | null;
  swatch_hex?: string | null;
  is_lab_calibrated?: boolean;
}

export interface DeveloperComponentFormula {
  developer_id?: string | null;
  developer_name: string;
  concentration_percent: number;
  volume_in_vol?: number | null;
  parts: number;
  weight_grams?: number | null;
}

export interface FormulationStage {
  stage_number: number;
  manufacturer_id?: string | null;
  manufacturer_name?: string | null;
  service_type: ServiceClassification;
  stage_description: string;
  target_regions: HairRegion[];
  products: ProductComponentFormula[];
  developer?: DeveloperComponentFormula | null;
  mixing_ratio_text: string;
  development_time_minutes: number;
  development_time_range: string;
  heat_permitted: boolean;
  application_instructions: string;
  rules_applied: string[];
  source_document_references: string[];
}

export interface RegionFormulationPlan {
  region: HairRegion;
  initial_level: number;
  target_level: number;
  level_delta: number;
  service_classification: ServiceClassification;
  stages: FormulationStage[];
  grey_coverage_notes?: string | null;
  special_mix_notes?: string | null;
  repigmentation_notes?: string | null;
  porosity_compensation_notes?: string | null;
}

export interface LabMeasurement {
  l_star?: number | string | null;
  a_star?: number | string | null;
  b_star?: number | string | null;
  status?: string;
}

export interface PredictedResult {
  universal_colour?: {
    level: UniversalLevel;
    primary_tone: ToneFamily;
    secondary_tone?: ToneFamily | null;
    tone_intensity: ToneIntensity;
  } | null;
  lab_measurement?: LabMeasurement | null;
  illuminant_labs?: {
    D65?: LabMeasurement;
    A?: LabMeasurement;
    SALON_LED?: LabMeasurement;
    [key: string]: LabMeasurement | undefined;
  } | null;
  predicted_delta_e00?: number | null;
  match_percentage?: number | null;
  delta_l_star?: number | null;
  delta_c_star?: number | null;
  delta_h_star?: number | null;
  predicted_swatch_hex?: string | null;
  metamerism_d65_to_a?: number | null;
  metamerism_d65_to_led?: number | null;
  metamerism_risk?: "LOW" | "MODERATE" | "HIGH" | null;
  confidence: "HIGH" | "MEDIUM" | "LOW" | "INSUFFICIENT";
  swatch_lab_calibrated?: boolean;
  calibration_coverage?: number;
  guarantee_disclaimer: string;
}

export interface FallbackBlendComponent {
  shade_code: string;
  shade_name: string;
  percentage: number;
  weight_grams: number | string;
  swatch_hex?: string | null;
  component_role?: string | null;
}

export interface MultiBowlBrandPair {
  primary_stage_number: number;
  primary_manufacturer_name: string;
  secondary_stage_number: number;
  secondary_manufacturer_id: string;
  secondary_manufacturer_name: string;
  secondary_shades: string[];
  predicted_delta_e00: number;
  stage_manufacturer_ids: Record<number, string>;
}

export interface BrandFallbackRecommendation {
  tier: "EXACT" | "SAME_BRAND_BLEND" | "SINGLE_CLOSEST" | "BRAND_SWITCH_RECOMMENDED";
  exact_match_available: boolean;
  same_brand_delta_e00?: number | null;
  single_closest_delta_e00?: number | null;
  blend_components: FallbackBlendComponent[];
  recommended_manufacturer_id?: string | null;
  recommended_manufacturer_name?: string | null;
  recommended_shades: string[];
  recommended_delta_e00?: number | null;
  recommended_stage_number?: number | null;
  recommended_multi_bowl_pairs?: MultiBowlBrandPair[];
  reason: string;
}

export interface CrossBrandPlanSummary {
  manufacturer_id: string;
  manufacturer_name: string;
  status: FormulationResultStatus;
  service_classification: ServiceClassification;
  stages_count: number;
  primary_shades: string[];
  developer_volumes: number[];
  predicted_delta_e00?: number | null;
  match_percentage?: number | null;
  single_tube_match_percentage?: number | null;
  selection_type?: "SINGLE_TUBE" | "MULTI_TUBE_BLEND" | "INTERMIX" | "LIGHTENING_ONLY" | null;
  tube_count?: number;
  blend_components?: FallbackBlendComponent[];
  predicted_swatch_hex?: string | null;
  calibration_coverage?: number;
  product_line_name?: string | null;
  service_type?: string | null;
  warnings_count: number;
}

export interface FormulationResultResponse {
  formulation_id: string;
  status: FormulationResultStatus;
  market: string;
  manufacturer_id?: string | null;
  manufacturer_name?: string | null;
  catalogue_version_id?: string | null;
  engine_version: string;
  assessment_id?: string | null;
  target_colour_id?: string | null;
  service_classification: ServiceClassification;
  stages: FormulationStage[];
  regions: RegionFormulationPlan[];
  shared_regional_formulation: boolean;
  safety_checks: SafetyCheckResult[];
  warnings: string[];
  missing_information: string[];
  predicted_result: PredictedResult;
  source_references: string[];
  chemical_equivalence: "NOT_ESTABLISHED";
  cross_brand_alternatives?: CrossBrandPlanSummary[];
  is_cross_brand_multi_bowl?: boolean;
  fallback_recommendation?: BrandFallbackRecommendation | null;
  evaluated_at: string;
  technique?: string;
  exposed_underlying_pigment?: string | null;
  counter_toner_recommendation?: string | null;
}

export interface SalonStockState {
  excluded_manufacturer_ids: string[];
  excluded_shade_codes_by_brand: Record<string, string[]>;
  updated_at?: string | null;
}

export interface BrandCalibrationStatus {
  manufacturer_id: string;
  manufacturer: string;
  swatch_count: number;
  total_shades: number;
  coverage_pct: number;
  logged_test_count: number;
  measured_n: number;
  mean_delta_l?: number | null;
  mean_delta_a?: number | null;
  mean_delta_b?: number | null;
  mean_delta_e00?: number | null;
}

export interface CalibrationStatusResponse {
  total_swatches: number;
  total_logged_tests: number;
  brands: BrandCalibrationStatus[];
}

export interface StrandTestCreateRequest {
  manufacturer_id?: string | null;
  manufacturer?: string | null;
  product_line?: string;
  shade_code: string;
  shade_name?: string;
  uhcr_level: number;
  primary_tone: ToneFamily;
  secondary_tone?: ToneFamily | null;
  start_level?: number;
  developer_pct?: number;
  grey_percentage?: number;
  measured_l_star: number;
  measured_a_star: number;
  measured_b_star: number;
  notes?: string;
}

export interface StrandTestEntryResponse {
  logged_at: string;
  manufacturer: string;
  product_line: string;
  shade_code: string;
  shade_name: string;
  uhcr_level: number;
  primary_tone: string;
  secondary_tone: string | null;
  start_level: number;
  developer_pct: number;
  grey_percentage: number;
  measured_lab: number[];
  predicted_lab: number[];
  delta_e00: number;
  delta_l_star: number;
  delta_c_star: number;
  delta_h_star: number;
  notes: string;
}
