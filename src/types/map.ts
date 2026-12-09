export type RoadClass = 'expressway' | 'highway' | 'county' | 'avenue' | 'local' | string;

export type BuildingType =
  | 'teleport_hub'
  | 'city_hall'
  | 'headquarters'
  | 'arena'
  | 'port'
  | 'airport'
  | 'warehouse'
  | 'system_shop'
  | 'gas_station'
  | 'public_building'
  | 'landmark'
  | 'commercial'
  | 'residential'
  | 'industrial'
  | string;

export type MapHeadingMode = 'north_up' | 'follow_heading';

export interface MapMetadata {
  mapName: string;
  exportedAt?: string;
  version?: string;
  coordinateSystem?: string;
}

export interface MapNode {
  id: string;
  x: number;
  z: number;
  crossingType?: string;
  overpassEdgeIds?: string[];
  isInterchange?: boolean;
  interchangeName?: string;
  driveTransition?: 'rhd_to_lhd' | 'lhd_to_rhd' | string;
}

export interface MapEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  roadClass: RoadClass;
  name: string;
  length?: number;
  oneWay?: boolean;
  speedWeight?: number;
  highwayRoute?: string;
  elevation?: number;
}

export interface MapIntersection {
  nodeId: string;
  x: number;
  z: number;
  roadNames: string[];
  edgeIds: string[];
}

export interface MapBuilding {
  id: string;
  type: BuildingType;
  category?: string;
  name: string;
  x: number;
  z: number;
  shape?: 'rect' | 'point' | string;
  width?: number;
  depth?: number;
  rotation?: number;
  notes?: string;
}

export interface MapLabel {
  id: string;
  name: string;
  tier?: 'large' | 'medium' | 'small' | string;
  x: number;
  z: number;
  notes?: string;
}

export interface Point2D {
  x: number;
  z: number;
}

export interface MapArea {
  id: string;
  kind?: string;
  name?: string;
  points: Point2D[];
  color?: string;
}

export interface MapDistrict {
  id: string;
  name: string;
  color?: string;
  polygon?: Point2D[];
  points?: Point2D[];
  vertices?: Point2D[];
  notes?: string;
}

export interface MetroStation {
  id: string;
  name: string;
  x: number;
  z: number;
  line?: string;
  color?: string;
}

export interface MetroEdge {
  id: string;
  fromStationId: string;
  toStationId: string;
  line?: string;
  color?: string;
  length?: number;
}

export interface RaceRoute {
  id: string;
  name: string;
  color?: string;
  isLoop?: boolean;
  points: Point2D[];
}

export interface MapData {
  metadata: MapMetadata;
  nodes: MapNode[];
  edges: MapEdge[];
  intersections?: MapIntersection[];
  buildings: MapBuilding[];
  labels?: MapLabel[];
  districts?: MapDistrict[];
  waterAreas?: MapArea[];
  greenAreas?: MapArea[];
  metroStations?: MetroStation[];
  metroEdges?: MetroEdge[];
  raceRoutes?: RaceRoute[];
}

export type RoutePreference = 'fastest' | 'shortest' | 'transit';

export type VehicleId = 'pedestrian' | 'ice_boat' | 'horse' | 'pig' | 'boat' | 'shiwa_fly';

export type PickTarget = 'origin' | 'destination' | { waypoint: number };

export interface BookmarkPlace {
  id: string;
  label: string;
  x: number;
  z: number;
  note?: string;
  createdAt: number;
}

export interface LocationTarget {
  kind: 'building' | 'coord' | 'road' | 'bookmark';
  label: string;
  x: number;
  z: number;
  buildingId?: string;
  building?: MapBuilding;
  bookmarkId?: string;
  districtName?: string;
}

export type RouteLegKind = 'walk' | 'road' | 'teleport' | 'metro' | 'ferry' | 'fly' | 'waypoint';

export interface DriveTransitionMarker {
  x: number;
  z: number;
  type: string;
  distanceAlongSeg: number;
}

export interface DriveTransitionEvent {
  id: string;
  x: number;
  z: number;
  type: string;
  roadName: string;
  segmentIndex: number;
  distanceAlongRoute: number;
  alertText: string;
}

export interface RouteSegment {
  kind: RouteLegKind;
  points: Point2D[];
  roadName: string;
  roadClass?: RoadClass;
  highwayRoute?: string;
  elevation?: number;
  legIndex?: number;
  distance: number;
  isClosedWarning?: boolean;
  stepIndex?: number;
  driveTransitions?: DriveTransitionMarker[];
}

export interface RouteStep {
  id: string;
  kind: RouteLegKind;
  instruction: string;
  roadName: string;
  roadClass?: RoadClass;
  highwayRoute?: string;
  elevation?: number;
  directionLabel: string;
  turnLabel: string;
  distance: number;
  focusPoint: Point2D;
  isClosedWarning?: boolean;
  driveTransitionAlert?: string;
}

export interface RouteResult {
  origin: LocationTarget;
  destination: LocationTarget;
  waypoints?: LocationTarget[];
  preference: RoutePreference;
  segments: RouteSegment[];
  steps: RouteStep[];
  driveTransitions?: DriveTransitionEvent[];
  totalDistance: number;
  roadDistance: number;
  walkDistance: number;
  teleportCount: number;
  ferryCount?: number;
  estimatedSeconds: number;
  usedTeleport: boolean;
  usedFerry?: boolean;
  unreachable?: boolean;
  needsBoat?: boolean;
  notice?: string;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

export interface LayerVisibility {
  buildingTypes: Record<string, boolean>;
  roadClasses: Record<string, boolean>;
  showDistricts: boolean;
  showGrid: boolean;
  showMetro: boolean;
  showRaceRoutes?: boolean;
}

export interface CameraState {
  x: number; // MC world X at screen center
  z: number; // MC world Z at screen center
  zoom: number; // pixels per MC block
}
