declare module 'saxen' {
  export class Parser {
    on(event: 'error', callback: (error: Error) => void): void;
    on(event: 'closeTag', callback: (name: string) => void): void;
    on(event: 'openTag', callback: (
      name: string, attributes: () => Record<string, string>, decodeEntities: (value: string) => string,
    ) => void): void;
    write(xml: string): void;
    end(): void;
  }
}
