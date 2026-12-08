`timescale 1ns / 1ps

module csi2_packet_parser (
    input  wire        byte_clk,
    input  wire        rst_n,
    input  wire [15:0] aligned_data,
    input  wire        aligned_valid,
    input  wire        packet_end,
    output reg         frame_start,
    output reg         frame_end,
    output reg  [15:0] pixel_pair,
    output reg         pixel_valid,
    output reg         line_last,
    output reg         ecc_error,
    output reg         crc_error
);

    localparam [5:0] DT_FRAME_START = 6'h00;
    localparam [5:0] DT_FRAME_END   = 6'h01;
    localparam [5:0] DT_RAW8        = 6'h2A;

    localparam [2:0] ST_IDLE    = 3'd0,
                     ST_HDR_HI  = 3'd1,
                     ST_PAYLOAD = 3'd2,
                     ST_CRC     = 3'd3;

    reg [2:0]  state;
    reg [15:0] hdr_lo;
    reg [15:0] word_count;
    reg [15:0] byte_cnt;
    reg [15:0] crc_reg;

    // Standard MIPI CSI-2 24-bit Hamming ECC generator
    function [5:0] calc_ecc(input [23:0] d);
        begin
            calc_ecc[0] = d[0]^d[1]^d[2]^d[4]^d[5]^d[7]^d[10]^d[11]^d[13]^d[16]^d[20]^d[21]^d[22]^d[23];
            calc_ecc[1] = d[0]^d[1]^d[3]^d[4]^d[6]^d[8]^d[10]^d[12]^d[14]^d[17]^d[20]^d[21]^d[22]^d[23];
            calc_ecc[2] = d[0]^d[2]^d[3]^d[5]^d[6]^d[9]^d[11]^d[12]^d[15]^d[18]^d[20]^d[21]^d[22];
            calc_ecc[3] = d[1]^d[2]^d[3]^d[7]^d[8]^d[9]^d[13]^d[14]^d[15]^d[19]^d[20]^d[21]^d[23];
            calc_ecc[4] = d[4]^d[5]^d[6]^d[7]^d[8]^d[9]^d[16]^d[17]^d[18]^d[19]^d[20]^d[22]^d[23];
            calc_ecc[5] = d[10]^d[11]^d[12]^d[13]^d[14]^d[15]^d[16]^d[17]^d[18]^d[19]^d[21]^d[22]^d[23];
        end
    endfunction

    // 16-bit parallel CRC-16 CCITT (poly 0x8408 LSB-first) over 2 bytes
    function [15:0] next_crc16(input [15:0] crc_in, input [15:0] data_in);
        reg [15:0] c;
        integer b;
        begin
            c = crc_in;
            for (b = 0; b < 16; b = b + 1) begin
                if ((c[0] ^ data_in[b]) == 1'b1)
                    c = (c >> 1) ^ 16'h8408;
                else
                    c = (c >> 1);
            end
            next_crc16 = c;
        end
    endfunction

    wire [23:0] full_hdr = {aligned_data[7:0], hdr_lo};
    wire [5:0]  rx_ecc   = aligned_data[13:8];
    wire [5:0]  exp_ecc  = calc_ecc(full_hdr);
    wire [5:0]  data_type = hdr_lo[5:0];
    wire [15:0] pkt_wc    = {aligned_data[7:0], hdr_lo[15:8]};

    always @(posedge byte_clk or negedge rst_n) begin
        if (!rst_n) begin
            state       <= ST_IDLE;
            hdr_lo      <= 16'd0;
            word_count  <= 16'd0;
            byte_cnt    <= 16'd0;
            crc_reg     <= 16'hFFFF;
            frame_start <= 1'b0;
            frame_end   <= 1'b0;
            pixel_pair  <= 16'd0;
            pixel_valid <= 1'b0;
            line_last   <= 1'b0;
            ecc_error   <= 1'b0;
            crc_error   <= 1'b0;
        end else begin
            frame_start <= 1'b0;
            frame_end   <= 1'b0;
            pixel_valid <= 1'b0;
            line_last   <= 1'b0;

            if (packet_end) begin
                state <= ST_IDLE;
            end else if (aligned_valid) begin
                case (state)
                    ST_IDLE: begin
                        hdr_lo <= aligned_data;
                        state  <= ST_HDR_HI;
                    end

                    ST_HDR_HI: begin
                        if (rx_ecc != exp_ecc) begin
                            ecc_error <= 1'b1;
                            state     <= ST_IDLE;
                        end else begin
                            ecc_error <= 1'b0;
                            if (data_type == DT_FRAME_START) begin
                                frame_start <= 1'b1;
                                state       <= ST_IDLE;
                            end else if (data_type == DT_FRAME_END) begin
                                frame_end <= 1'b1;
                                state     <= ST_IDLE;
                            end else if (data_type == DT_RAW8 && pkt_wc > 16'd0) begin
                                word_count <= pkt_wc;
                                byte_cnt   <= 16'd0;
                                crc_reg    <= 16'hFFFF;
                                state      <= ST_PAYLOAD;
                            end else begin
                                state <= ST_IDLE;
                            end
                        end
                    end

                    ST_PAYLOAD: begin
                        pixel_pair  <= aligned_data;
                        pixel_valid <= 1'b1;
                        crc_reg     <= next_crc16(crc_reg, aligned_data);

                        if (byte_cnt + 16'd2 >= word_count) begin
                            line_last <= 1'b1;
                            state     <= ST_CRC;
                        end else begin
                            byte_cnt <= byte_cnt + 16'd2;
                        end
                    end

                    ST_CRC: begin
                        crc_error <= (aligned_data != crc_reg);
                        state     <= ST_IDLE;
                    end

                    default: state <= ST_IDLE;
                endcase
            end
        end
    end

endmodule