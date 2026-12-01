import { MidiMapping } from '../types';

const MIDI_STORAGE_KEY = 'winglive_midi_map_v1';

export type MidiLearnTarget = Omit<MidiMapping, 'ccKey'>;

export class MidiControllerManager {
  private mappings = new Map<string, MidiMapping>();
  private learnTarget: MidiLearnTarget | null = null;
  private deviceNames: string[] = [];
  private initialized = false;
  private onValueCallback:
    | ((mapping: MidiMapping, normalized0to1: number) => void)
    | null = null;
  private onStateChange: (() => void) | null = null;

  constructor() {
    this.loadSavedMappings();
  }

  private loadSavedMappings(): void {
    // Load sensible default CC 0..7 -> CH 1..8 Faders (176 = Channel 1 Control Change)
    for (let i = 0; i < 8; i++) {
      const ccKey = `176:${i}`;
      this.mappings.set(ccKey, {
        ccKey,
        targetType: 'ch-fader',
        targetId: `ch${i + 1}`,
        label: `CH 0${i + 1} Fader`,
      });
    }
    this.mappings.set('176:8', {
      ccKey: '176:8',
      targetType: 'main-fader',
      targetId: 'main',
      label: 'Main FOH Fader',
    });

    try {
      const raw = localStorage.getItem(MIDI_STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw) as MidiMapping[];
        list.forEach((m) => this.mappings.set(m.ccKey, m));
      }
    } catch {}
  }

  private persist(): void {
    try {
      localStorage.setItem(
        MIDI_STORAGE_KEY,
        JSON.stringify(Array.from(this.mappings.values()))
      );
    } catch {}
  }

  async connect(
    onValue: (mapping: MidiMapping, normalized0to1: number) => void,
    onUpdateUI: () => void
  ): Promise<boolean> {
    this.onValueCallback = onValue;
    this.onStateChange = onUpdateUI;

    if (!('requestMIDIAccess' in navigator)) {
      return false;
    }

    try {
      const access = await navigator.requestMIDIAccess();
      this.initialized = true;

      const bindInputs = () => {
        const names: string[] = [];
        access.inputs.forEach((input) => {
          names.push(input.name || 'USB MIDI Surface');
          input.onmidimessage = (ev) => this.handleMidiMessage(ev.data);
        });
        this.deviceNames = names;
        this.onStateChange?.();
      };

      bindInputs();
      access.onstatechange = () => bindInputs();
      return true;
    } catch {
      return false;
    }
  }

  armLearn(target: MidiLearnTarget | null): void {
    this.learnTarget = target;
    this.onStateChange?.();
  }

  getLearnTarget(): MidiLearnTarget | null {
    return this.learnTarget;
  }

  getDeviceNames(): string[] {
    return this.deviceNames;
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  isConnected(): boolean {
    return this.initialized;
  }

  getMappings(): MidiMapping[] {
    return Array.from(this.mappings.values());
  }

  private handleMidiMessage(data: Uint8Array | null): void {
    if (!data || data.length < 3) return;
    const status = data[0];
    const cmd = status & 0xf0;
    // Control Change (0xB0) or Pitch Bend faders (0xE0, Mackie Control!)
    if (cmd !== 0xb0 && cmd !== 0xe0) return;

    const ccKey = cmd === 0xe0 ? `pb:${status & 0x0f}` : `${status}:${data[1]}`;
    const norm =
      cmd === 0xe0
        ? ((data[2] << 7) | data[1]) / 16383
        : Math.max(0, Math.min(1, data[2] / 127));

    if (this.learnTarget) {
      const bound: MidiMapping = {
        ccKey,
        ...this.learnTarget,
      };
      this.mappings.set(ccKey, bound);
      this.learnTarget = null;
      this.persist();
      this.onStateChange?.();
    }

    const hit = this.mappings.get(ccKey);
    if (hit && this.onValueCallback) {
      this.onValueCallback(hit, norm);
    }
  }
}

export const midiManager = new MidiControllerManager();
