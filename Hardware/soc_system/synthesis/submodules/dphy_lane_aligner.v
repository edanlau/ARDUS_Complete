`timescale 1ns / 1ps

module dphy_lane_aligner (
    input  wire        byte_clk,
    input  wire        rst_n,
    input  wire        lp_hs_active,   // High when D-PHY lanes are in High-Speed (HS) mode
    input  wire [7:0]  raw_lane0,      // From ISERDESE2 Lane 0
    input  wire [7:0]  raw_lane1,      // From ISERDESE2 Lane 1
    output reg  [15:0] aligned_data,   // {lane1_byte, lane0_byte}
    output reg         aligned_valid,
    output reg         packet_end
);

    localparam [7:0] MIPI_SOT_SYNC = 8'hB8;

    reg [15:0] shift_l0, shift_l1;
    reg [2:0]  bit_offset_l0, bit_offset_l1;
    reg        locked_l0, locked_l1;
    reg        hs_active_d;

    // Combinational bit-slice selector helper
    function [7:0] extract_byte(input [15:0] window, input [2:0] offset);
        begin
            extract_byte = window[offset +: 8];
        end
    endfunction

    integer i;
    reg [2:0] found_idx_l0, found_idx_l1;
    reg       sot_hit_l0, sot_hit_l1;

    always @(*) begin
        sot_hit_l0   = 1'b0;
        found_idx_l0 = 3'd0;
        sot_hit_l1   = 1'b0;
        found_idx_l1 = 3'd0;

        for (i = 0; i < 8; i = i + 1) begin
            if (shift_l0[i +: 8] == MIPI_SOT_SYNC) begin
                sot_hit_l0   = 1'b1;
                found_idx_l0 = i[2:0];
            end
            if (shift_l1[i +: 8] == MIPI_SOT_SYNC) begin
                sot_hit_l1   = 1'b1;
                found_idx_l1 = i[2:0];
            end
        end
    end

    always @(posedge byte_clk or negedge rst_n) begin
        if (!rst_n) begin
            shift_l0      <= 16'd0;
            shift_l1      <= 16'd0;
            bit_offset_l0 <= 3'd0;
            bit_offset_l1 <= 3'd0;
            locked_l0     <= 1'b0;
            locked_l1     <= 1'b0;
            aligned_data  <= 16'd0;
            aligned_valid <= 1'b0;
            packet_end    <= 1'b0;
            hs_active_d   <= 1'b0;
        end else begin
            hs_active_d <= lp_hs_active;
            shift_l0    <= {raw_lane0, shift_l0[15:8]};
            shift_l1    <= {raw_lane1, shift_l1[15:8]};
            packet_end  <= (hs_active_d && !lp_hs_active);

            if (!lp_hs_active) begin
                locked_l0     <= 1'b0;
                locked_l1     <= 1'b0;
                aligned_valid <= 1'b0;
            end else begin
                if (!locked_l0 && sot_hit_l0) begin
                    locked_l0     <= 1'b1;
                    bit_offset_l0 <= found_idx_l0;
                end
                if (!locked_l1 && sot_hit_l1) begin
                    locked_l1     <= 1'b1;
                    bit_offset_l1 <= found_idx_l1;
                end

                // Output aligned bytes on every cycle AFTER SoT (0xB8) lock
                if (locked_l0 && locked_l1) begin
                    aligned_data  <= {extract_byte(shift_l1, bit_offset_l1),
                                      extract_byte(shift_l0, bit_offset_l0)};
                    aligned_valid <= 1'b1;
                end else begin
                    aligned_valid <= 1'b0;
                end
            end
        end
    end

endmodule