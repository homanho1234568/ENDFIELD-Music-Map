declare module 'accept-language-parser' {
    const parser: {
        parse: (header: string) => Array<{
            code: string;
            script?: string;
            region?: string;
            quality: number;
        }>;
        pick: (
            supported: string[],
            header: string,
            options?: { loose?: boolean },
        ) => string | null;
    };
    export default parser;
}
