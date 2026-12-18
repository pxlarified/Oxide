static NSString *voiceRowAt(NSEvent *event, NSRegularExpression *voiceLabel) {
    NSPoint point = [event.window convertPointToScreen:event.locationInWindow];
    id item = [event.window.contentView accessibilityHitTest:point];
    for (int depth = 0; item && depth < 8; depth++) {
        if (![item respondsToSelector:@selector(accessibilityRole)]) break;
        NSString *role = [item accessibilityRole];
        if ([role isEqual:NSAccessibilityButtonRole] || [role isEqual:NSAccessibilityLinkRole]) {
            if (![item respondsToSelector:@selector(accessibilityIdentifier)] ||
                ![[item accessibilityIdentifier] isEqual:@"sidebar-channel"]) return nil;
            NSString *label = [item accessibilityLabel];
            if (!label.length) label = [item accessibilityTitle];
            if (!label.length) return nil;
            NSTextCheckingResult *match = [voiceLabel firstMatchInString:label options:0 range:NSMakeRange(0, label.length)];
            if (!match) return nil;
            NSRect frame = [item accessibilityFrame];
            return [NSString stringWithFormat:@"%ld/%@/%@", (long)event.windowNumber,
                    [label substringWithRange:match.range], NSStringFromRect(frame)];
        }
        if (![item respondsToSelector:@selector(accessibilityParent)]) break;
        item = [item accessibilityParent];
    }
    return nil;
}

static void installVoiceDoubleClick(NSString *pattern) {
    NSRegularExpression *voiceLabel = [NSRegularExpression regularExpressionWithPattern:pattern options:0 error:NULL];
    __block NSString *pending;
    __block NSTimeInterval firstClick;
    __block BOOL suppressUp = NO;
    [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown | NSEventMaskLeftMouseUp
        handler:^NSEvent *(NSEvent *event) {
            if (event.type == NSEventTypeLeftMouseUp) {
                BOOL suppress = suppressUp;
                suppressUp = NO;
                return suppress ? nil : event;
            }
            NSString *row = voiceRowAt(event, voiceLabel);
            suppressUp = row && (![pending isEqual:row] || event.timestamp - firstClick > 0.5);
            pending = suppressUp ? row : nil;
            firstClick = event.timestamp;
            return suppressUp ? nil : event;
        }];
}
