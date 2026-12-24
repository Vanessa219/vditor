// 强调标记紧邻空白时无法解析，需将首尾空白留在标记之外
export const splitEdgeSpace = (text: string) => {
    const content = text.trim();
    const start = text.indexOf(content);
    return {
        content,
        leading: text.substring(0, start),
        trailing: text.substring(start + content.length),
    };
};
