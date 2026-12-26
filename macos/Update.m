#import "Update.h"
#import <AppKit/AppKit.h>
#import <CommonCrypto/CommonDigest.h>

#ifdef OXIDE_VERSION
static void updateFailed(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"Could not download, verify or open the Oxide update.";
        [alert addButtonWithTitle:@"View releases"];
        [alert addButtonWithTitle:@"Cancel"];
        if (alert.runModal == NSAlertFirstButtonReturn)
            [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:@"https://github.com/pxlarified/Oxide/releases/latest"]];
    });
}

static BOOL verified(NSURL *file, NSString *digest) {
    NSData *data = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedAlways error:nil];
    if (!data.length || data.length > UINT32_MAX) return NO;
    unsigned char hash[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, hash);
    NSMutableString *actual = [NSMutableString stringWithString:@"sha256:"];
    for (int i = 0; i < sizeof(hash); i++) [actual appendFormat:@"%02x", hash[i]];
    return [actual isEqual:digest];
}

static void downloadInstaller(NSString *tag, NSString *digest) {
    NSString *url = [NSString stringWithFormat:@"https://github.com/pxlarified/Oxide/releases/download/%@/Oxide.dmg", tag];
    [[NSURLSession.sharedSession downloadTaskWithURL:[NSURL URLWithString:url]
        completionHandler:^(NSURL *file, NSURLResponse *response, NSError *error) {
            if (error || !verified(file, digest)) return updateFailed();
            NSFileManager *manager = NSFileManager.defaultManager;
            NSURL *downloads = [manager URLsForDirectory:NSDownloadsDirectory inDomains:NSUserDomainMask].firstObject;
            NSURL *image = [downloads URLByAppendingPathComponent:[NSString stringWithFormat:@"Oxide-%@.dmg", tag]];
            if ([manager fileExistsAtPath:image.path])
                image = [downloads URLByAppendingPathComponent:[NSString stringWithFormat:@"Oxide-%@-%@.dmg", tag, NSUUID.UUID.UUIDString]];
            if (![manager moveItemAtURL:file toURL:image error:nil]) return updateFailed();

            // A previous installer may still be mounted at /Volumes/Oxide.
            NSTask *mount = [NSTask new];
            mount.executableURL = [NSURL fileURLWithPath:@"/usr/bin/hdiutil"];
            mount.arguments = @[@"attach", @"-plist", @"-readonly", @"-nobrowse", image.path];
            NSPipe *pipe = [NSPipe pipe];
            mount.standardOutput = pipe;
            if (![mount launchAndReturnError:nil]) return updateFailed();
            NSData *output = pipe.fileHandleForReading.readDataToEndOfFile;
            [mount waitUntilExit];
            if (mount.terminationStatus) return updateFailed();
            NSDictionary *result = [NSPropertyListSerialization propertyListWithData:output options:0 format:nil error:nil];
            for (NSDictionary *volume in result[@"system-entities"]) {
                NSString *path = [volume[@"mount-point"] stringByAppendingPathComponent:@"Oxide Installer.app"];
                if (!path || ![manager fileExistsAtPath:path]) continue;
                NSWorkspaceOpenConfiguration *config = NSWorkspaceOpenConfiguration.configuration;
                config.createsNewApplicationInstance = YES;
                [NSWorkspace.sharedWorkspace openApplicationAtURL:[NSURL fileURLWithPath:path] configuration:config
                    completionHandler:^(NSRunningApplication *app, NSError *failure) {
                        if (failure) updateFailed();
                    }];
                return;
            }
            updateFailed();
        }] resume];
}

void checkOxideUpdate(void) {
    NSURL *url = [NSURL URLWithString:@"https://api.github.com/repos/pxlarified/Oxide/releases/latest"];
    [[NSURLSession.sharedSession dataTaskWithURL:url completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        if (error || [(NSHTTPURLResponse *)response statusCode] != 200) return;
        NSDictionary *release = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if (![release isKindOfClass:NSDictionary.class]) return;
        NSString *tag = release[@"tag_name"];
        NSPredicate *stable = [NSPredicate predicateWithFormat:@"SELF MATCHES %@", @"v[0-9]+[.][0-9]+[.][0-9]+"];
        if (![tag isKindOfClass:NSString.class] || ![stable evaluateWithObject:tag]) return;
        NSString *current = @OXIDE_VERSION;
        NSString *base = [current componentsSeparatedByString:@"-"].firstObject;
        NSComparisonResult order = [[tag substringFromIndex:1] compare:base options:NSNumericSearch];
        if (order == NSOrderedAscending || (order == NSOrderedSame && [current isEqual:base])) return;
        NSString *digest = nil;
        for (NSDictionary *asset in release[@"assets"])
            if ([asset[@"name"] isEqual:@"Oxide.dmg"]) digest = asset[@"digest"];
        dispatch_async(dispatch_get_main_queue(), ^{
            NSAlert *alert = [NSAlert new];
            alert.messageText = [NSString stringWithFormat:@"Oxide %@ is available", tag];
            alert.informativeText = [NSString stringWithFormat:@"You have v%@. Download and open the new installer? Quit Discord before installing.", current];
            [alert addButtonWithTitle:@"Download update"];
            [alert addButtonWithTitle:@"Later"];
            if (alert.runModal != NSAlertFirstButtonReturn) return;
            if (![digest isKindOfClass:NSString.class]) return updateFailed();
            downloadInstaller(tag, digest);
        });
    }] resume];
}
#else
void checkOxideUpdate(void) {}
#endif
