export type VoiceGender = "female" | "male";

export type VoiceEngine = "neural" | "device";

export type ReadingStyle = "natural" | "warm" | "calm";

export type AppTab = "library" | "reader" | "voices";

export interface VoiceProfile {
  id: VoiceGender;
  name: string;
  genderLabel: string;
  timbre: string;
  description: string;
  bestFor: string;
  sampleText: string;
}

export interface BookSegment {
  id: string;
  index: number;
  pageNumber: number;
  text: string;
  isHeading?: boolean;
  continuesPrevious?: boolean;
}

export interface BookItem {
  id: string;
  title: string;
  author: string;
  totalPages: number;
  totalWords: number;
  estimatedMinutes: number;
  coverUrl: string;
  isSample: boolean;
  hasPdfBinary?: boolean;
  createdAt: number;
  lastSegmentIndex: number;
  segments: BookSegment[];
}

export interface BookmarkItem {
  id: string;
  bookId: string;
  bookTitle: string;
  segmentIndex: number;
  pageNumber: number;
  excerpt: string;
  createdAt: number;
}

export interface ReaderPreferences {
  engine: VoiceEngine;
  voice: VoiceGender;
  style: ReadingStyle;
  playbackRate: number;
  volume: number;
  fontSize: "sm" | "md" | "lg";
  deviceFemaleVoiceURI?: string;
  deviceMaleVoiceURI?: string;
}
