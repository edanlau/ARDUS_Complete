`timescale 1ns / 1ps

module ov9281_mipi_axis_top_altera #(
    parameter AXI_CLK_FREQ_MHZ = 100,
    parameter PREPEND_HEADER   = 1
)(
    input  wire        mipi_clk_p,
    input  wire [1:0]  mipi_data_p,
    input  wire        mipi_lp_hs_valid,
    input  wire        tpg_enable,

    input  wire        m_axis_aclk,
    input  wire        m_axis_aresetn,

    output wire [31:0] m_axis_tdata,
    output wire [3:0]  m_axis_tkeep,
    output wire        m_axis_tvalid,
    input  wire        m_axis_tready,
    output wire        m_axis_tlast,
    output wire        m_axis_tuser,
    output wire        frame_end_irq
);

    wire byte_clk;
    wire [15:0] lvds_rx_data;
    wire [7:0] raw_lane [0:1];

    assign raw_lane[0] = lvds_rx_data[7:0];
    assign raw_lane[1] = lvds_rx_data[15:8];

    mipi_lvds_rx_ip u_intel_lvds_rx (
        .rx_in      (mipi_data_p),
        .rx_inclock (mipi_clk_p),
        .rx_out     (lvds_rx_data),
        .rx_outclock(byte_clk)
    );

    wire [15:0] aligned_data;
    wire        aligned_valid;
    wire        packet_end;

    dphy_lane_aligner u_aligner (
        .byte_clk     (byte_clk),
        .rst_n        (m_axis_aresetn),
        .lp_hs_active (mipi_lp_hs_valid),
        .raw_lane0    (raw_lane[0]),
        .raw_lane1    (raw_lane[1]),
        .aligned_data (aligned_data),
        .aligned_valid(aligned_valid),
        .packet_end   (packet_end)
    );

    wire        frame_start;
    wire        frame_end;
    wire [15:0] pixel_pair;
    wire        pixel_valid;
    wire        line_last;
    wire        ecc_error;
    wire        crc_error;

    csi2_packet_parser u_parser (
        .byte_clk     (byte_clk),
        .rst_n        (m_axis_aresetn),
        .aligned_data (aligned_data),
        .aligned_valid(aligned_valid),
        .packet_end   (packet_end),
        .frame_start  (frame_start),
        .frame_end    (frame_end),
        .pixel_pair   (pixel_pair),
        .pixel_valid  (pixel_valid),
        .line_last    (line_last),
        .ecc_error    (ecc_error),
        .crc_error    (crc_error)
    );

    assign frame_end_irq = frame_end;

    reg sof_pending;
    always @(posedge byte_clk or negedge m_axis_aresetn) begin
        if (!m_axis_aresetn)
            sof_pending <= 1'b0;
        else if (frame_start)
            sof_pending <= 1'b1;
        else if (pixel_valid)
            sof_pending <= 1'b0;
    end

    // Switch-controlled Test-Pattern Generator (SW[0] == 1 -> TPG, SW[0] == 0 -> OV9281 MIPI)
    reg [9:0]  tpg_x_pair;
    reg [9:0]  tpg_y;
    reg [7:0]  tpg_frame;
    wire       fifo_full;
    wire       tpg_mode  = tpg_enable;
    wire       tpg_wr_en = tpg_mode && !fifo_full;
    wire       tpg_sof   = (tpg_x_pair == 10'd0) && (tpg_y == 10'd0);
    wire       tpg_eol   = (tpg_x_pair == 10'd639);
    wire [7:0] pix0      = (tpg_x_pair[7:0] ^ tpg_y[7:0]) + tpg_frame;
    wire [7:0] pix1      = ((tpg_x_pair[7:0] + 8'd1) ^ tpg_y[7:0]) + tpg_frame;

    always @(posedge m_axis_aclk or negedge m_axis_aresetn) begin
        if (!m_axis_aresetn) begin
            tpg_x_pair <= 10'd0;
            tpg_y      <= 10'd0;
            tpg_frame  <= 8'd0;
        end else if (tpg_wr_en) begin
            if (tpg_x_pair == 10'd639) begin
                tpg_x_pair <= 10'd0;
                if (tpg_y == 10'd799) begin
                    tpg_y     <= 10'd0;
                    tpg_frame <= tpg_frame + 8'd4;
                end else begin
                    tpg_y <= tpg_y + 10'd1;
                end
            end else begin
                tpg_x_pair <= tpg_x_pair + 10'd1;
            end
        end
    end

    wire        fifo_wr_clk  = tpg_mode ? m_axis_aclk : byte_clk;
    wire [17:0] fifo_wr_data = tpg_mode ? {tpg_sof, tpg_eol, pix1, pix0}
                                        : {sof_pending, line_last, pixel_pair};
    wire        fifo_wr_en   = tpg_mode ? tpg_wr_en : pixel_valid;

    wire [17:0] fifo_rd_data;
    wire        fifo_empty;
    wire        fifo_rd_en;

    async_cdc_fifo_altera #(
        .DATA_WIDTH(18),
        .ADDR_WIDTH(10)
    ) u_cdc_fifo (
        .wr_clk  (fifo_wr_clk),
        .wr_rst_n(m_axis_aresetn),
        .wr_data (fifo_wr_data),
        .wr_en   (fifo_wr_en),
        .full    (fifo_full),
        .rd_clk  (m_axis_aclk),
        .rd_rst_n(m_axis_aresetn),
        .rd_data (fifo_rd_data),
        .rd_en   (fifo_rd_en),
        .empty   (fifo_empty)
    );

    wire [3:0] raw_tkeep;
    assign m_axis_tkeep = 4'b0000;

    axis_frame_packager #(
        .AXI_CLK_FREQ_MHZ(AXI_CLK_FREQ_MHZ),
        .PREPEND_HEADER  (PREPEND_HEADER)
    ) u_axis_packager (
        .axi_aclk     (m_axis_aclk),
        .axi_aresetn  (m_axis_aresetn),
        .fifo_rd_data (fifo_rd_data),
        .fifo_empty   (fifo_empty),
        .fifo_rd_en   (fifo_rd_en),
        .ecc_err_flag (ecc_error),
        .crc_err_flag (crc_error),
        .fifo_ovf_flag(fifo_full),
        .m_axis_tdata (m_axis_tdata),
        .m_axis_tkeep (raw_tkeep),
        .m_axis_tvalid(m_axis_tvalid),
        .m_axis_tready(m_axis_tready),
        .m_axis_tlast (m_axis_tlast),
        .m_axis_tuser (m_axis_tuser)
    );

endmodule
