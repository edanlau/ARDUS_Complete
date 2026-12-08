#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <unistd.h>
#include <time.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <netinet/tcp.h>

#define WIDTH       1280
#define HEIGHT      800
#define HDR_BYTES   0
#define FRAME_BYTES (WIDTH * HEIGHT)
#define DMA_BYTES   (HDR_BYTES + FRAME_BYTES)
#define DMA_PHYS    0x3F000000U
#define CSR_PHYS    0xFF240000U
#define PORT        5000

typedef struct __attribute__((packed)) {
    uint32_t read_addr;
    uint32_t write_addr;
    uint32_t length;
    uint32_t control;
} msgdma_desc_t;

static double now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000.0 + ts.tv_nsec / 1e6;
}

static int send_all(int sock, const void *buf, size_t len) {
    const uint8_t *p = (const uint8_t *)buf;
    size_t sent = 0;
    while (sent < len) {
        ssize_t n = send(sock, p + sent, len - sent, MSG_NOSIGNAL);
        if (n <= 0) return -1;
        sent += (size_t)n;
    }
    return 0;
}

static void reset_msgdma(volatile uint32_t *csr) {
    csr[1] = 0x00000002U;
    int r = 0;
    while ((csr[0] & 0x40U) && ++r < 10000) usleep(10);
    if (r >= 10000) printf("WARN: csr[0]=0x%08X\n", csr[0]);
    csr[0] = 0xFFFFFFFFU;
}

int main(int argc, char **argv) {
    int test_mode = (argc > 1 && strcmp(argv[1], "--test") == 0);
    setvbuf(stdout, NULL, _IOLBF, 0);

    int mem_fd = open("/dev/mem", O_RDWR | O_SYNC);
    if (mem_fd < 0) { perror("open /dev/mem"); return 1; }

    volatile uint32_t *csr = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_SHARED, mem_fd, CSR_PHYS);
    volatile msgdma_desc_t *desc = (volatile msgdma_desc_t *)((uint8_t *)csr + 0x20);
    uint8_t *ddr_buf = mmap(NULL, DMA_BYTES * 2, PROT_READ | PROT_WRITE, MAP_SHARED, mem_fd, DMA_PHYS);
    uint8_t *tx_buf = malloc(FRAME_BYTES);

    if (csr == MAP_FAILED || ddr_buf == MAP_FAILED || !tx_buf) { perror("mmap/malloc"); return 1; }

    reset_msgdma(csr);

    int srv = socket(AF_INET, SOCK_STREAM, 0);
    int opt = 1;
    setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt));

    struct sockaddr_in addr = {
        .sin_family = AF_INET,
        .sin_addr.s_addr = INADDR_ANY,
        .sin_port = htons(PORT)
    };
    if (bind(srv, (struct sockaddr *)&addr, sizeof(addr)) < 0) { perror("bind"); return 1; }
    listen(srv, 1);
    printf("OV9281 streamer listening on port %d (%s mode)...\n",
           PORT, test_mode ? "TEST PATTERN" : "LIVE DMA");

    while (1) {
        int cli = accept(srv, NULL, NULL);
        if (cli < 0) continue;
        int sndbuf = 2 * 1024 * 1024;
        setsockopt(cli, IPPROTO_TCP, TCP_NODELAY, &opt, sizeof(opt));
        setsockopt(cli, SOL_SOCKET, SO_SNDBUF, &sndbuf, sizeof(sndbuf));
        printf("Client connected.\n");

        uint32_t frame_id = 0;
        double acc_dma = 0.0, acc_copy = 0.0, acc_net = 0.0;

        while (1) {
            double t0 = now_ms();
            if (test_mode) {
                for (int y = 0; y < HEIGHT; y++) {
                    memset(ddr_buf + HDR_BYTES + y * WIDTH, (uint8_t)((y + frame_id * 4) & 0xFF), WIDTH);
                }
            } else {
                csr[0] = 0xFFFFFFFFU;
                desc->read_addr  = 0x00000000;
                desc->write_addr = DMA_PHYS;
                desc->length     = FRAME_BYTES;
                desc->control    = (1U << 31); // GO (exact 1,024,000-byte frame)

                int polls = 0;
                while (csr[0] & 0x00000001U) {
                    usleep(10);
                    if (++polls > 100000) {
                        printf("DMA timeout at frame %u: Status=0x%08X Fill=0x%08X (resetting)\n",
                               frame_id, csr[0], csr[2]);
                        reset_msgdma(csr);
                        break;
                    }
                }
            }
            double t1 = now_ms();

            memcpy(tx_buf, ddr_buf + HDR_BYTES, FRAME_BYTES);
            double t2 = now_ms();

            uint32_t hdr[2] = { 0x55AA55AAU, frame_id++ };
            if (send_all(cli, hdr, sizeof(hdr)) < 0) break;
            if (send_all(cli, tx_buf, FRAME_BYTES) < 0) break;
            double t3 = now_ms();

            acc_dma  += (t1 - t0);
            acc_copy += (t2 - t1);
            acc_net  += (t3 - t2);

            if ((frame_id % 30) == 0) {
                double total = acc_dma + acc_copy + acc_net;
                printf("Frame %u | avg DMA: %.2f ms | memcpy: %.2f ms | TCP: %.2f ms | %.1f FPS\n",
                       frame_id, acc_dma / 30.0, acc_copy / 30.0, acc_net / 30.0, 30000.0 / total);
                acc_dma = acc_copy = acc_net = 0.0;
            }
        }
        close(cli);
        printf("Client disconnected.\n");
    }
    return 0;
}