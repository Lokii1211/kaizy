export interface TradeDef {
  key: string;
  name: string;
  icon: string;
  subSkills: { key: string; label: string; min: number; max: number }[];
}

export const TRADES: TradeDef[] = [
  {
    key: "electrician",
    name: "Electrician",
    icon: "⚡",
    subSkills: [
      { key: "fan_repair", label: "Fan / Light repair", min: 150, max: 300 },
      { key: "mcb_repair", label: "MCB / Switchboard", min: 200, max: 400 },
      { key: "wiring_fault", label: "Wiring fault", min: 300, max: 700 },
      { key: "full_wiring", label: "Full wiring", min: 1200, max: 3500 },
      { key: "ac_electrical", label: "AC electrical", min: 400, max: 900 },
      { key: "inverter", label: "Inverter / Battery", min: 500, max: 1000 },
      { key: "cctv_smart", label: "CCTV / Smart home", min: 600, max: 1500 },
    ],
  },
  {
    key: "plumber",
    name: "Plumber",
    icon: "🔧",
    subSkills: [
      { key: "tap_repair", label: "Tap repair", min: 150, max: 300 },
      { key: "pipe_leak", label: "Pipe leak", min: 250, max: 600 },
      { key: "drain_block", label: "Drain cleaning", min: 200, max: 500 },
      { key: "toilet_repair", label: "Toilet repair", min: 300, max: 700 },
      { key: "water_motor", label: "Water motor", min: 400, max: 900 },
      { key: "pipe_burst", label: "Pipe burst (emergency)", min: 500, max: 1200 },
    ],
  },
  {
    key: "mechanic",
    name: "Mechanic",
    icon: "🚗",
    subSkills: [
      { key: "puncture_bike", label: "Puncture (bike)", min: 80, max: 150 },
      { key: "puncture_car", label: "Puncture (car)", min: 150, max: 280 },
      { key: "puncture_truck", label: "Puncture (truck)", min: 250, max: 500 },
      { key: "battery_jump", label: "Battery jumpstart", min: 250, max: 400 },
      { key: "engine_stall", label: "Engine stall", min: 500, max: 1200 },
      { key: "car_towing", label: "Car towing", min: 600, max: 1500 },
      { key: "brake_issue", label: "Brake issue", min: 300, max: 700 },
    ],
  },
  {
    key: "ac_repair",
    name: "AC Repair",
    icon: "❄️",
    subSkills: [
      { key: "not_cooling", label: "Not cooling", min: 350, max: 800 },
      { key: "gas_refill", label: "Gas refill", min: 700, max: 1400 },
      { key: "cleaning", label: "Cleaning", min: 300, max: 600 },
      { key: "installation", label: "Installation", min: 800, max: 1800 },
      { key: "pcb_repair", label: "PCB repair", min: 900, max: 2200 },
    ],
  },
  {
    key: "carpenter",
    name: "Carpenter",
    icon: "🪚",
    subSkills: [
      { key: "door_window", label: "Door / Window", min: 250, max: 600 },
      { key: "furniture_repair", label: "Furniture repair", min: 300, max: 800 },
      { key: "lock_hardware", label: "Lock / Hardware", min: 200, max: 500 },
    ],
  },
  {
    key: "painter",
    name: "Painter",
    icon: "🎨",
    subSkills: [
      { key: "room_painting", label: "Room painting", min: 1500, max: 4000 },
      { key: "wall_patch", label: "Wall patch", min: 300, max: 700 },
      { key: "waterproofing_paint", label: "Waterproofing", min: 1200, max: 3000 },
    ],
  },
  {
    key: "mason",
    name: "Mason",
    icon: "⚒️",
    subSkills: [
      { key: "tile_repair", label: "Tile repair", min: 400, max: 1000 },
      { key: "waterproofing_mason", label: "Waterproofing", min: 800, max: 2000 },
      { key: "concrete_work", label: "Concrete work", min: 600, max: 1800 },
    ],
  },
  {
    key: "locksmith",
    name: "Locksmith",
    icon: "🔒",
    subSkills: [
      { key: "door_lock", label: "Door lock", min: 200, max: 500 },
      { key: "padlock", label: "Padlock", min: 150, max: 350 },
      { key: "digital_lock", label: "Digital lock", min: 500, max: 1200 },
    ],
  },
];

