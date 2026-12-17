export type Mission = {
  mission_id: number;
  donor_name: string;
  blood_group: string;
  status: string;
  hospital: string;
  last_move: string;
  hospital_lat: string | null;
  hospital_lng: string | null;
  rider_lat: string | null;
  rider_lng: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
};

export type Reports = Record<string, Record<string, unknown>[]>;

export type Contact = { contact_id: number; role: string; name: string; phone: string };

export type Relay = {
  relay_id: number;
  request_id: number;
  note: string | null;
  created_at: string;
  blood_group: string;
  hospital: string;
  asked_by: string;
  asked_by_name: string;
  asked_by_phone: string;
  other_name: string | null;
  other_phone: string | null;
};

export type OpsTab = "all" | "attention" | "calls" | "flight" | "funds" | "reports";

export type OpsCallFn = (path: string, body?: object, doneMsg?: string) => Promise<void>;
