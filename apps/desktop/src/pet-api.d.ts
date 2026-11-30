export type PetMode = 'park' | 'drive';

export type PetApi = {
  hide(): void;
  onShow(callback: () => void): () => void;
  onConfigure(callback: () => void): () => void;
};

declare global {
  interface Window {
    joyRideDesktop: PetApi;
  }
}
