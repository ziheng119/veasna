import type { DrugUnit } from "@/constants/drugUnits";

export interface Drug {
    id: number;
    drug_name: string;
    // On the shelf, in `unit`. Pending prescriptions reserve part of it.
    stock_count: number;
    // What the stock is counted in; null for drugs added before units.
    unit?: DrugUnit | null;
    // The 100% mark for the stock badge; null until the first stock count above 0.
    total_stock_level?: number | null;
    reserved_count?: number;
    // stock_count - reserved_count: what can still be prescribed or dispensed.
    available_count?: number;
    last_updated_at: string;
    last_updated_by: number;
    created_at: string;
}

export interface PharmacyStats {
    total_medications: number;
    total_stock: number;
    total_reserved?: number;
    out_of_stock: number;
    low_stock: number;
    medium_stock?: number;
    // total_stock split by unit; unit null: drugs without one.
    stock_by_unit?: { unit: DrugUnit | null; total: number }[];
}
