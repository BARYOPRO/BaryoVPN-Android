#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern char* CGoInvoke(char* requestJSON);
extern void CGoFree(char* value);

static char* read_file(const char* path, size_t* length) {
  FILE* file = fopen(path, "rb");
  if (file == NULL) return NULL;
  if (fseek(file, 0, SEEK_END) != 0) { fclose(file); return NULL; }
  long size = ftell(file);
  if (size < 0 || fseek(file, 0, SEEK_SET) != 0) { fclose(file); return NULL; }
  char* data = calloc((size_t)size + 1, 1);
  if (data == NULL) { fclose(file); return NULL; }
  size_t read = fread(data, 1, (size_t)size, file);
  fclose(file);
  if (read != (size_t)size) { free(data); return NULL; }
  *length = read;
  return data;
}

static char* escape_json(const char* raw, size_t length) {
  if (length > (SIZE_MAX - 1) / 6) return NULL;
  char* escaped = calloc(length * 6 + 1, 1);
  if (escaped == NULL) return NULL;
  size_t out = 0;
  for (size_t i = 0; i < length; ++i) {
    const unsigned char ch = (unsigned char)raw[i];
    switch (ch) {
      case '"': escaped[out++] = '\\'; escaped[out++] = '"'; break;
      case '\\': escaped[out++] = '\\'; escaped[out++] = '\\'; break;
      case '\b': escaped[out++] = '\\'; escaped[out++] = 'b'; break;
      case '\f': escaped[out++] = '\\'; escaped[out++] = 'f'; break;
      case '\n': escaped[out++] = '\\'; escaped[out++] = 'n'; break;
      case '\r': escaped[out++] = '\\'; escaped[out++] = 'r'; break;
      case '\t': escaped[out++] = '\\'; escaped[out++] = 't'; break;
      default:
        if (ch < 0x20) {
          snprintf(escaped + out, 7, "\\u%04x", ch);
          out += 6;
        } else {
          escaped[out++] = (char)ch;
        }
    }
  }
  return escaped;
}

static char* make_request(const char* method, const char* field, const char* escaped) {
  const size_t capacity = strlen(method) + strlen(field) + strlen(escaped) + 96;
  char* request = calloc(capacity, 1);
  if (request == NULL) return NULL;
  snprintf(request, capacity,
    "{\"apiVersion\":3,\"method\":\"%s\",\"payload\":{\"%s\":\"%s\"}}",
    method, field, escaped);
  return request;
}

static int invoke_success(char* request) {
  if (request == NULL) return 0;
  char* response = CGoInvoke(request);
  free(request);
  if (response == NULL) return 0;
  puts(response);
  const int success = strstr(response, "\"success\":true") != NULL;
  CGoFree(response);
  return success;
}

int main(int argc, char** argv) {
  if (argc < 2 || argc > 3 || (argc == 3 && strcmp(argv[2], "--run") != 0)) {
    fprintf(stderr, "usage: %s /path/to/xray-config.json [--run]\n", argv[0]);
    return 2;
  }
  size_t length = 0;
  char* raw = read_file(argv[1], &length);
  if (raw == NULL) return 3;
  char* escaped = escape_json(raw, length);
  free(raw);
  if (escaped == NULL) return 4;

  if (!invoke_success(make_request("testXray", "xrayJson", escaped))) {
    free(escaped);
    return 1;
  }
  if (argc == 2) { free(escaped); return 0; }
  if (!invoke_success(make_request("runXray", "xrayJson", escaped))) {
    free(escaped);
    return 1;
  }
  free(escaped);
  char stopRequest[] = "{\"apiVersion\":3,\"method\":\"stopXray\",\"payload\":{}}";
  return invoke_success(strdup(stopRequest)) ? 0 : 1;
}
