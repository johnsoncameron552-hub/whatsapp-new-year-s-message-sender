#include <jni.h>
#include <android/log.h>
#include <pthread.h>
#include <unistd.h>
#include <cstdio>
#include <string>
#include <vector>
#include "node.h"

// Node prints to stdout and stderr, which Android throws away. Pass them on to the system log.
static void *forward_output(void *arg) {
    FILE *in = fdopen(static_cast<int>(reinterpret_cast<intptr_t>(arg)), "r");
    char line[1024];
    while (in && fgets(line, sizeof line, in)) __android_log_write(ANDROID_LOG_INFO, "MidnightToast", line);
    return nullptr;
}

extern "C" JNIEXPORT jint JNICALL
Java_app_midnighttoast_Engine_run(JNIEnv *env, jclass, jobjectArray args) {
    int fds[2];
    if (pipe(fds) == 0) {
        setvbuf(stdout, nullptr, _IOLBF, 0);
        setvbuf(stderr, nullptr, _IONBF, 0);
        dup2(fds[1], STDOUT_FILENO);
        dup2(fds[1], STDERR_FILENO);
        pthread_t thread;
        if (pthread_create(&thread, nullptr, forward_output, reinterpret_cast<void *>(static_cast<intptr_t>(fds[0]))) == 0) pthread_detach(thread);
    }

    // libuv needs all arguments next to each other in one block of memory.
    std::string block;
    std::vector<size_t> starts;
    const jsize count = env->GetArrayLength(args);
    for (jsize i = 0; i < count; i++) {
        auto arg = static_cast<jstring>(env->GetObjectArrayElement(args, i));
        const char *text = env->GetStringUTFChars(arg, nullptr);
        starts.push_back(block.size());
        block.append(text).push_back('\0');
        env->ReleaseStringUTFChars(arg, text);
        env->DeleteLocalRef(arg);
    }
    std::vector<char *> argv;
    for (size_t start : starts) argv.push_back(&block[start]);
    argv.push_back(nullptr);
    return node::Start(count, argv.data());
}
