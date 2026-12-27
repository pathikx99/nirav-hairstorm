/**
 * Formulation API Service
 */

import { apiClient } from "./api";
import {
  FormulationEvaluateRequest,
  FormulationResultResponse,
} from "../types/formulation";
import { Manufacturer } from "../types/manufacturer";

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

export interface StockExclusionsResponse {
  salon_id: string;
  exclusions: Record<string, string[]>;
  storage_mode: string;
}

export async function getStockExclusions(
  salonId = "default"
): Promise<StockExclusionsResponse> {
  const res = await fetch(
    `/api/inventory/exclusions?salon_id=${encodeURIComponent(salonId)}`,
    { cache: "no-store" }
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch stock exclusions (${res.status})`);
  }
  return res.json() as Promise<StockExclusionsResponse>;
}

export async function saveStockExclusions(
  exclusions: Record<string, string[]>,
  salonId = "default"
): Promise<StockExclusionsResponse> {
  const res = await fetch("/api/inventory/exclusions", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ salon_id: salonId, exclusions }),
  });
  if (!res.ok) {
    throw new Error(`Failed to save stock exclusions (${res.status})`);
  }
  return res.json() as Promise<StockExclusionsResponse>;
}
