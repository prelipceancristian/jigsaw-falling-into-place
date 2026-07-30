export type RoomStatus = "in_progress" | "completed";

export type Room = {
  id: string;
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  boardWidth: number;
  boardHeight: number;
  cols: number;
  rows: number;
  seed: number;
  status: RoomStatus;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
};

export type GroupState = {
  id: number;
  originX: number;
  originY: number;
  z: number;
};

export type PieceState = {
  idx: number;
  groupId: number;
};

export type Player = {
  id: string;
  name: string;
  color: string;
};

export type GrabDeniedReason = "held_by_other";

// `pieceId` is a piece's `idx` — pieces have no identity beyond their index.
export type ClientMessage =
  | { type: "join"; roomId: string; playerName: string; color: string }
  | { type: "grab"; pieceId: number }
  | { type: "move"; groupId: number; originX: number; originY: number }
  | { type: "drop"; groupId: number; originX: number; originY: number }
  | { type: "cursor"; x: number; y: number }
  | { type: "ping" };

export type ServerMessage =
  | {
      type: "room_state";
      room: Room;
      groups: GroupState[];
      pieces: PieceState[];
      players: Player[];
    }
  | { type: "player_joined"; player: Player }
  | { type: "player_left"; playerId: string }
  | { type: "group_grabbed"; groupId: number; playerId: string; z: number }
  | { type: "grab_denied"; pieceId: number; reason: GrabDeniedReason }
  | {
      type: "group_moved";
      groupId: number;
      originX: number;
      originY: number;
      playerId: string;
    }
  | {
      type: "group_dropped";
      groupId: number;
      originX: number;
      originY: number;
      z: number;
    }
  | {
      type: "groups_merged";
      survivingGroupId: number;
      absorbedGroupIds: number[];
      originX: number;
      originY: number;
    }
  | { type: "cursor_moved"; playerId: string; x: number; y: number }
  | { type: "puzzle_completed"; completedAt: number }
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

export type WSMessage = ClientMessage | ServerMessage;
