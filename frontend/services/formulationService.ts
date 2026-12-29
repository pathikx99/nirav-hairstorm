/**
 * Formulation API Service
 */

import { apiClient } from "./api";
import {
  CalibrationStatusResponse,
  FormulationEvaluateRequest,
  FormulationResultResponse,
  SalonStockState,
  StrandTestCreateRequest,
  StrandTestEntryResponse,
} from "../types/formulation";
import { Manufacturer, ManufacturerAudit } from "../types/manufacturer";

export async function evaluateFormulation(
  request: FormulationEvaluateRequest
): Promise<FormulationResultResponse> {
  return apiClient<FormulationResultResponse>("/formulations/evaluate", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

export async function getManufacturers(): Promise<Manufacturer[]> {
  return apiClient<Manufacturer[]>("/manufacturers");
}

export async function getManufacturerAudit(
  manufacturerId: string
): Promise<ManufacturerAudit> {
  return apiClient<ManufacturerAudit>(`/manufacturers/${encodeURIComponent(manufacturerId)}/audit`);
}

export async function getSalonStock(): Promise<SalonStockState> {
  return apiClient<SalonStockState>("/salon-stock");
}

export async function saveSalonStock(payload: {
  excluded_manufacturer_ids: string[];
  excluded_shade_codes_by_brand: Record<string, string[]>;
}): Promise<SalonStockState> {
  return apiClient<SalonStockState>("/salon-stock", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function getCalibrationStatus(): Promise<CalibrationStatusResponse> {
  return apiClient<CalibrationStatusResponse>("/calibration/status");
}

export async function logStrandTest(
  payload: StrandTestCreateRequest
): Promise<StrandTestEntryResponse> {
  return apiClient<StrandTestEntryResponse>("/calibration/strand-tests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
